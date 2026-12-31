/**
 * Serving a file with HTTP caching and compression (decision 0253): a weak `ETag` from a hash of the content,
 * `Last-Modified`, `304 Not Modified` for conditional requests, an optional `Cache-Control`, and the best encoding
 * the client accepts, read from a precompressed variant next to the file when `whippet build` wrote one.
 *
 * Callers decide which file a request names and check that it is safe to serve; this module only answers for it.
 */
import { lstat, stat } from "node:fs/promises";
import {
  addVary,
  compressBytes,
  isCompressible,
  MIN_COMPRESS_SIZE,
  negotiateEncoding,
  VARIANT_SUFFIX,
  type Encoding,
} from "./compress";
import type { SizeString } from "./size";
import type { OverloadOptions } from "./overload";

/**
 * `Cache-Control` of `public/` files unless the app sets its own: browsers keep the file but ask each time, and a
 * `304` answers when it has not changed. Their names carry no hash, so a longer lifetime would serve stale files
 * after a deploy.
 */
export const DEFAULT_PUBLIC_CACHE_CONTROL = "no-cache";

/**
 * The plugin's `http` option: compression and caching (decisions 0252 and 0253).
 *
 * @example
 * ```ts
 * whippet({ secret, public: "./public", http: { publicCacheControl: "public, max-age=3600" } });
 * ```
 */
export interface HttpOptions extends OverloadOptions {
  /**
   * Compress text responses (HTML, CSS, JavaScript, JSON, SVG, ...) of 1 KB or more with Brotli, zstd or gzip
   * when the request's `Accept-Encoding` allows it. Defaults to `true`.
   */
  readonly compress?: boolean;
  /** `Cache-Control` of files from `public/`. Defaults to `"no-cache"` (revalidate with the `ETag` every time). */
  readonly publicCacheControl?: string;
  /**
   * The largest request body a server route (`app/api`) reads, in bytes or `"2mb"`, also when it arrives without
   * `Content-Length`; a larger one is answered `413` (decision 0480). Form posts use `uploads.maxRequestSize`
   * instead, and a route may set its own with `defineRoute({ maxBody })`. Defaults to `"1mb"`.
   */
  readonly maxBody?: number | SizeString;
  /**
   * Stream pages whose `@route` defers a load: the shell goes out at once and each `@await` block's content follows
   * in the same response (decision 0741). `false` makes every page wait for all its loads. Defaults to `true`.
   */
  readonly stream?: boolean;
}

/** Files without a precompressed variant are compressed per request only up to this size. */
export const MAX_DYNAMIC_COMPRESS_SIZE = 1024 * 1024;

/**
 * Options of {@link fileResponse}.
 *
 * @example
 * ```ts
 * const options: FileOptions = { cacheControl: "no-cache", contentType: "text/html; charset=utf-8" };
 * ```
 */
export interface FileOptions {
  /** `Cache-Control` of the response. None when absent. */
  readonly cacheControl?: string;
  /** `Content-Type` of the response. Defaults to the type Bun infers from the file name. */
  readonly contentType?: string;
  /** Send compressed bodies to clients that accept them. Defaults to `true`. */
  readonly compress?: boolean;
}

interface Validator {
  readonly size: number;
  readonly mtimeMs: number;
  readonly etag: string;
}

/**
 * The ETag of each file served, kept while its size and modification time stay the same, so a file is hashed once
 * rather than on every request. Bounded by the number of files a directory holds.
 */
const validators = new Map<string, Validator>();

/**
 * The weak `ETag` of a file: its size and a 64-bit hash of its content. Weak, because one value covers every
 * encoding of the file.
 *
 * @example
 * ```ts
 * await fileEtag("/srv/public/app.css", await stat("/srv/public/app.css")); // 'W/"1f3a-2k9x0c..."'
 * ```
 */
export async function fileEtag(
  path: string,
  stats: { readonly size: number; readonly mtimeMs: number },
): Promise<string> {
  const known = validators.get(path);
  if (known?.size === stats.size && known.mtimeMs === stats.mtimeMs) return known.etag;
  const hash = Bun.hash(await Bun.file(path).arrayBuffer());
  const etag = `W/"${stats.size.toString(16)}-${hash.toString(36)}"`;
  validators.set(path, { size: stats.size, mtimeMs: stats.mtimeMs, etag });
  return etag;
}

/** Whether `If-None-Match` lists `etag`, compared weakly as RFC 9110 13.1.2 requires for GET and HEAD. */
function matchesEtag(header: string, etag: string): boolean {
  const opaque = (tag: string): string => (tag.startsWith("W/") ? tag.slice(2) : tag);
  const ours = opaque(etag);
  return header.split(",").some((tag) => {
    const trimmed = tag.trim();
    return trimmed === "*" || opaque(trimmed) === ours;
  });
}

/**
 * Whether a `GET` or `HEAD` request already holds the current file: `If-None-Match` decides when present, and
 * `If-Modified-Since` otherwise, at the one-second precision of HTTP dates.
 *
 * @example
 * ```ts
 * isNotModified(request, 'W/"1f3a-2k9x0c"', stats.mtimeMs); // true when the browser sent that ETag
 * ```
 */
export function isNotModified(request: Request, etag: string, mtimeMs: number): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch !== null) return matchesEtag(ifNoneMatch, etag);
  const ifModifiedSince = request.headers.get("if-modified-since");
  if (ifModifiedSince === null) return false;
  const since = Date.parse(ifModifiedSince);
  return !Number.isNaN(since) && Math.floor(mtimeMs / 1000) * 1000 <= since;
}

/**
 * The precompressed variant of `path` for `encoding`, when `whippet build` wrote one: a regular file (not a link,
 * so it cannot point elsewhere) in the same folder, at least as new as the file itself.
 */
async function variantOf(path: string, encoding: Encoding, mtimeMs: number): Promise<string | null> {
  const variant = path + VARIANT_SUFFIX[encoding];
  try {
    const stats = await lstat(variant);
    return stats.isFile() && stats.mtimeMs >= mtimeMs ? variant : null;
  } catch {
    return null;
  }
}

/**
 * Answers a request with a file the caller has already found and checked: `304` when the client's copy is
 * current, otherwise the file, compressed when the client accepts it and the type is text. The response carries
 * `ETag`, `Last-Modified`, `Vary: Accept-Encoding` for compressible files, and `options.cacheControl`. A `Range`
 * request gets the plain file, so byte offsets keep meaning what the client asked for.
 *
 * @example
 * ```ts
 * return fileResponse(request, "/srv/public/app.css", { cacheControl: "no-cache" });
 * ```
 */
export async function fileResponse(request: Request, path: string, options: FileOptions = {}): Promise<Response> {
  const stats = await stat(path);
  const file = Bun.file(path);
  const contentType = options.contentType ?? file.type;
  const headers = new Headers({
    "content-type": contentType,
    etag: await fileEtag(path, stats),
    "last-modified": new Date(stats.mtimeMs).toUTCString(),
  });
  if (options.cacheControl !== undefined) headers.set("cache-control", options.cacheControl);
  // An SVG opened on its own is a document that may run scripts with the site's origin; `sandbox` gives it a
  // unique origin and no scripts, and `<img>` ignores the header (decision 0373).
  if (/^image\/svg\+xml\b/i.test(contentType)) headers.set("content-security-policy", "sandbox");
  const compressible = (options.compress ?? true) && isCompressible(contentType) && stats.size >= MIN_COMPRESS_SIZE;
  if (compressible) addVary(headers);

  if (isNotModified(request, headers.get("etag") ?? "", stats.mtimeMs)) {
    headers.delete("content-type");
    return new Response(null, { status: 304, headers });
  }
  const head = request.method === "HEAD";
  const encoding =
    compressible && !request.headers.has("range") ? negotiateEncoding(request.headers.get("accept-encoding")) : null;
  if (encoding !== null) {
    const variant = await variantOf(path, encoding, stats.mtimeMs);
    if (variant !== null || stats.size <= MAX_DYNAMIC_COMPRESS_SIZE) {
      headers.set("content-encoding", encoding);
      if (head) return new Response(null, { headers });
      const body =
        variant !== null
          ? Bun.file(variant)
          : compressBytes(new Uint8Array(await file.arrayBuffer()), encoding, "fast");
      return new Response(body, { headers });
    }
  }
  if (head) {
    // No body to measure, so say how long the GET body would be.
    headers.set("content-length", String(stats.size));
    return new Response(null, { headers });
  }
  return new Response(file, { headers });
}
