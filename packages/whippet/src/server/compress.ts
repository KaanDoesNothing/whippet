/**
 * Response compression (decision 0252): Brotli, zstd or gzip, chosen from the request's `Accept-Encoding`, for
 * text responses of at least {@link MIN_COMPRESS_SIZE} bytes. Every response that could have been compressed says
 * `Vary: Accept-Encoding`, so a shared cache never hands a compressed body to a client that cannot read it.
 *
 * Dynamic responses use fast levels; `whippet build` writes static variants at the highest levels once
 * ({@link precompress}).
 */
import {
  brotliCompressSync,
  constants,
  createBrotliCompress,
  createGzip,
  createZstdCompress,
  type BrotliCompress,
  type Gzip,
  type ZstdCompress,
} from "node:zlib";
import { isStreamedBody, markStreamed } from "./stream";

/** A content coding Whippet writes. */
export type Encoding = "br" | "zstd" | "gzip";

/** Server preference when the client accepts several equally: smallest output first. */
const PREFERENCE: readonly Encoding[] = ["br", "zstd", "gzip"];

/** File name suffix of a precompressed variant, as `whippet build` writes it. */
export const VARIANT_SUFFIX: Readonly<Record<Encoding, string>> = { br: ".br", zstd: ".zst", gzip: ".gz" };

/**
 * Bodies smaller than this are sent as they are: below about 1 KB the coding's framing and the CPU time cost more
 * than the bytes saved.
 */
export const MIN_COMPRESS_SIZE = 1024;

/**
 * Picks the coding for a request from its `Accept-Encoding` header, or `null` for none. Codings with `q=0` are
 * refused, `*` stands for every coding not named, and ties go to Brotli, then zstd, then gzip.
 *
 * @example
 * ```ts
 * negotiateEncoding("gzip, deflate, br, zstd"); // "br"
 * negotiateEncoding("gzip;q=1, br;q=0.5"); // "gzip"
 * negotiateEncoding(null); // null
 * ```
 */
export function negotiateEncoding(header: string | null): Encoding | null {
  if (header === null || header === "") return null;
  const quality = new Map<string, number>();
  for (const part of header.split(",")) {
    const [name = "", ...params] = part.split(";");
    let q = 1;
    for (const param of params) {
      const [key, value] = param.split("=");
      if (key?.trim().toLowerCase() === "q") q = Number(value?.trim() ?? "1");
    }
    if (!Number.isNaN(q)) quality.set(name.trim().toLowerCase(), q);
  }
  const wildcard = quality.get("*") ?? 0;
  let best: Encoding | null = null;
  let bestQ = 0;
  for (const encoding of PREFERENCE) {
    const q = quality.get(encoding) ?? (encoding === "gzip" ? (quality.get("x-gzip") ?? wildcard) : wildcard);
    if (q > bestQ) {
      best = encoding;
      bestQ = q;
    }
  }
  return best;
}

/** Media types worth compressing. Images, fonts, video and archives are compressed already. */
const COMPRESSIBLE =
  /^(?:text\/(?:html|css|plain|javascript|xml|csv|markdown)|application\/(?:javascript|ecmascript|json|xml|manifest\+json|ld\+json|[\w.-]+\+(?:json|xml))|image\/svg\+xml)$/;

/**
 * Whether a `Content-Type` names a text format worth compressing. `text/event-stream` is not: it must reach the
 * browser event by event.
 *
 * @example
 * ```ts
 * isCompressible("text/html; charset=utf-8"); // true
 * isCompressible("image/png"); // false
 * ```
 */
export function isCompressible(contentType: string | null): boolean {
  if (contentType === null) return false;
  const essence = (contentType.split(";")[0] ?? "").trim().toLowerCase();
  return COMPRESSIBLE.test(essence);
}

/** How hard to compress: `fast` for a response being sent now, `best` for a file compressed once at build time. */
export type Effort = "fast" | "best";

/**
 * Compresses bytes with one coding. Fast levels (Brotli 5, zstd 3, gzip 6) cost about 0.1 to 0.2 ms for a 70 KB
 * page; best levels (Brotli 11, zstd 19, gzip 9) save another 10 to 15% for files compressed once.
 *
 * @example
 * ```ts
 * const body = compressBytes(new TextEncoder().encode(html), "br", "fast");
 * ```
 */
export function compressBytes(
  data: Uint8Array<ArrayBuffer>,
  encoding: Encoding,
  effort: Effort,
): Uint8Array<ArrayBuffer> {
  const best = effort === "best";
  if (encoding === "gzip") return Bun.gzipSync(data, { level: best ? 9 : 6 });
  // Bun returns a new Buffer over a plain ArrayBuffer, never shared memory; its typings only say ArrayBufferLike.
  if (encoding === "zstd") return Bun.zstdCompressSync(data, { level: best ? 19 : 3 }) as Uint8Array<ArrayBuffer>;
  return brotliCompressSync(data, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: best ? 11 : 5,
      [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
    },
  });
}

/**
 * Adds `Accept-Encoding` to a response's `Vary` header unless it is there already (or `Vary: *`).
 *
 * @example
 * ```ts
 * addVary(headers); // Vary: Accept-Encoding
 * ```
 */
export function addVary(headers: Headers): void {
  const vary = headers.get("vary");
  if (vary === null || vary.trim() === "") {
    headers.set("vary", "Accept-Encoding");
    return;
  }
  const names = vary.split(",").map((name) => name.trim().toLowerCase());
  if (!names.includes("accept-encoding") && !names.includes("*")) headers.set("vary", `${vary}, Accept-Encoding`);
}

/** A strong `ETag` names exact bytes; once the bytes are encoded, only a weak one still holds (RFC 9110 8.8.3). */
function weaken(headers: Headers): void {
  const etag = headers.get("etag");
  if (etag !== null && !etag.startsWith("W/")) headers.set("etag", `W/${etag}`);
}

/** Statuses whose responses have no body to compress, or one that must stay byte-exact. */
function hasBody(status: number): boolean {
  return status !== 204 && status !== 206 && status !== 304 && status >= 200;
}

/**
 * Compresses a response for a request when that is worth it, or returns it unchanged: the request must accept a
 * coding Whippet writes, the response must be a compressible type of at least {@link MIN_COMPRESS_SIZE} bytes, and
 * it must not be encoded already, a range, or marked `Cache-Control: no-transform`. The body is read into memory,
 * so streamed responses (`text/event-stream`) are never touched.
 *
 * @example
 * ```ts
 * app.mapResponse(({ request, responseValue }) =>
 *   responseValue instanceof Response ? compressResponse(request, responseValue) : undefined,
 * );
 * ```
 */
export async function compressResponse(request: Request, response: Response): Promise<Response> {
  const headers = response.headers;
  if (!hasBody(response.status) || response.body === null) return response;
  if (headers.has("content-encoding") || headers.has("content-range")) return response;
  if (!isCompressible(headers.get("content-type"))) return response;
  if (/(?:^|,)\s*no-transform\s*(?:,|$)/i.test(headers.get("cache-control") ?? "")) return response;
  if (isStreamedBody(response.body)) return compressStream(request, response, response.body);
  const length = headers.get("content-length");
  if (length !== null && Number(length) < MIN_COMPRESS_SIZE) return response;

  const data = new Uint8Array(await response.arrayBuffer());
  const next = new Headers(headers);
  const init = { status: response.status, statusText: response.statusText, headers: next };
  if (data.length < MIN_COMPRESS_SIZE) return new Response(data, init);
  // From here the body depends on Accept-Encoding, whether or not this client gets it compressed.
  addVary(next);
  const encoding = negotiateEncoding(request.headers.get("accept-encoding"));
  if (encoding === null) return new Response(data, init);
  next.set("content-encoding", encoding);
  next.delete("content-length");
  weaken(next);
  // A HEAD response carries the headers a GET would, without spending the time to compress.
  return new Response(request.method === "HEAD" ? null : compressBytes(data, encoding, "fast"), init);
}

/** A compressor of one coding at the fast level, as {@link compressBytes} uses per request. */
function compressor(encoding: Encoding): Gzip | BrotliCompress | ZstdCompress {
  if (encoding === "gzip") return createGzip({ level: 6 });
  if (encoding === "zstd") return createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: 3 } });
  return createBrotliCompress({
    params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT },
  });
}

/**
 * Compresses a streamed page piece by piece (decision 0741): after every piece the compressor is flushed, so the
 * browser can show the shell before the slow content arrives. Flushing costs a few bytes per piece; a streamed
 * page has a handful of pieces.
 *
 * @example
 * ```ts
 * const compressed = compressPieces(body, "br");
 * ```
 */
export function compressPieces(body: ReadableStream<Uint8Array>, encoding: Encoding): ReadableStream<Uint8Array> {
  const zip = compressor(encoding);
  const reader = body.getReader();
  const output: Uint8Array[] = [];
  zip.on("data", (data: Uint8Array) => output.push(data));
  const take = (): Uint8Array => {
    const joined = new Uint8Array(output.reduce((size, part) => size + part.length, 0));
    let at = 0;
    for (const part of output) {
      joined.set(part, at);
      at += part.length;
    }
    output.length = 0;
    return joined;
  };
  return markStreamed(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await reader.read();
        if (next.done) {
          // `end` on the readable side: every byte of the coding's trailer has been passed to `data` by then.
          await new Promise<void>((resolve) => {
            zip.once("end", resolve);
            zip.end();
          });
          controller.enqueue(take());
          controller.close();
          return;
        }
        zip.write(next.value);
        await new Promise<void>((resolve) => {
          zip.flush(() => {
            resolve();
          });
        });
        controller.enqueue(take());
      },
      async cancel(reason) {
        zip.destroy();
        await reader.cancel(reason);
      },
    }),
  );
}

/** {@link compressResponse} for a streamed page: the same checks, without reading the body first. */
function compressStream(request: Request, response: Response, body: ReadableStream<Uint8Array>): Response {
  const next = new Headers(response.headers);
  addVary(next);
  const init = { status: response.status, statusText: response.statusText, headers: next };
  const encoding = negotiateEncoding(request.headers.get("accept-encoding"));
  if (encoding === null) return new Response(body, init);
  next.set("content-encoding", encoding);
  next.delete("content-length");
  weaken(next);
  return new Response(compressPieces(body, encoding), init);
}
