/**
 * Handing stored uploads back to browsers (decision 0455) with headers that stop them from running or sniffing:
 * the stored type, `nosniff`, a sandboxing Content Security Policy, and `attachment` unless the file is an image.
 */
import { formSettings } from "./config";
import { EXTENSIONS, isUploadType, type UploadType } from "./sniff";
import { checkKey, type UploadStorage } from "./storage";

/** Types a browser may show in place: images, which cannot run scripts when served with their own type. */
const INLINE: ReadonlySet<UploadType> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

/**
 * Options of {@link serveUpload}.
 *
 * @example
 * ```ts
 * const options: ServeUploadOptions = { name: "invoice.pdf", cache: "private, max-age=3600" };
 * ```
 */
export interface ServeUploadOptions {
  /** The name offered to save the file as; use the `name` of the {@link ReceivedFile}. Default: the key's. */
  readonly name?: string;
  /** Default: the app's `uploads.storage`. */
  readonly storage?: UploadStorage;
  /** `Cache-Control`. Default `private, no-cache`: uploads are often one person's, so shared caches skip them. */
  readonly cache?: string;
}

/** `filename*` per RFC 6266 and 8187, with an ASCII fallback for old clients. */
function disposition(kind: "inline" | "attachment", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Answers a stored upload, or `404` when there is none under `key`. The type comes from the key's extension, which
 * Whippet chose from the file's bytes when it was saved. Check that the visitor may see the file before calling it.
 *
 * @example
 * ```ts
 * // app/api/avatars/[key].ts
 * export const GET = ({ params }: ApiContext) => serveUpload(`avatars/${params.key}`);
 * ```
 */
export async function serveUpload(key: string, options: ServeUploadOptions = {}): Promise<Response> {
  let safe: string;
  try {
    safe = checkKey(key);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const storage = options.storage ?? formSettings().storage;
  const file = await storage.read(safe);
  const extension = /\.[a-z0-9]+$/.exec(safe)?.[0] ?? "";
  const type = Object.entries(EXTENSIONS).find(([, ext]) => ext === extension)?.[0];
  if (file === null || type === undefined || !isUploadType(type)) return new Response("Not found", { status: 404 });
  const name = options.name ?? safe.split("/").at(-1) ?? "download";
  return new Response(file, {
    headers: {
      "content-type": type.startsWith("text/") ? `${type}; charset=utf-8` : type,
      "content-disposition": disposition(INLINE.has(type) ? "inline" : "attachment", name),
      "x-content-type-options": "nosniff",
      // Even opened directly, the file runs nothing and cannot be framed by another site.
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "cross-origin-resource-policy": "same-origin",
      "cache-control": options.cache ?? "private, no-cache",
    },
  });
}
