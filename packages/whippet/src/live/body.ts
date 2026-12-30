/**
 * Reads an action request body with a size limit. `Content-Length` is checked first, then the bytes actually
 * received, because a chunked request has no length and a client can lie about it.
 */

/**
 * The outcome of {@link readBody}.
 *
 * @example
 * ```ts
 * const body: BodyResult = { ok: false, reason: "too large" };
 * ```
 */
export type BodyResult =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: "too large" | "not UTF-8" };

/**
 * Reads the body as UTF-8 text, refusing more than `limit` bytes.
 *
 * @example
 * ```ts
 * const body = await readBody(request, 1024 * 1024);
 * if (!body.ok && body.reason === "too large") return refuse(413, "The request body is too large.");
 * ```
 */
export async function readBody(request: Request, limit: number): Promise<BodyResult> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > limit) return { ok: false, reason: "too large" };
  if (request.body === null) return { ok: true, text: "" };
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return { ok: false, reason: "too large" };
    }
    chunks.push(value);
  }
  try {
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)) };
  } catch {
    return { ok: false, reason: "not UTF-8" };
  }
}
