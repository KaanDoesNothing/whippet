/**
 * Reading a form post with a size limit (decision 0453). The limit is checked on `Content-Length` before anything
 * is read, and again on the bytes as they arrive, so a lying or chunked request stops at the limit too.
 */

/** Content types of form posts, which the request guard and `form.parse(request)` read. */
const FORM_TYPES = /^(multipart\/form-data|application\/x-www-form-urlencoded)\s*(;|$)/i;

/**
 * Whether a request carries a form post.
 *
 * @example
 * ```ts
 * isFormPost(request); // true for <form method="post">
 * ```
 */
export function isFormPost(request: Request): boolean {
  return FORM_TYPES.test(request.headers.get("content-type") ?? "");
}

/**
 * The plugin's guard for form posts (decision 0453): a form post whose `Content-Length` (every browser sends one)
 * is over `limit` is answered `413` before Elysia reads a byte of the body. A chunked post has no length; Bun's own
 * `maxRequestBodySize` bounds it, and `form.parse(request)` stops reading at the limit. Other requests pass.
 *
 * @example
 * ```ts
 * plugin.onRequest(({ request }) => formPostGuard(request, settings.maxRequestSize));
 * ```
 */
export function formPostGuard(request: Request, limit: number): Response | undefined {
  if (request.method === "GET" || request.method === "HEAD" || !isFormPost(request)) return undefined;
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > limit) return new Response("The form post is too large.", { status: 413 });
  return undefined;
}

/**
 * Reads at most `limit` bytes of a body, or `null` when it is longer. Stops reading at the limit.
 *
 * @example
 * ```ts
 * const bytes = await readLimited(request, 16 * 1024 * 1024);
 * if (bytes === null) return new Response("Too large", { status: 413 });
 * ```
 */
export async function readLimited(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get("content-length") ?? "0") > limit) return null;
  if (request.body === null) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * A form post's fields, read with {@link readLimited} and parsed by the platform. `null` when the body is too
 * large; throws a `TypeError` when it is not a form.
 *
 * @example
 * ```ts
 * const data = await readForm(request, limit);
 * data?.get("email");
 * ```
 */
export async function readForm(request: Request, limit: number): Promise<FormData | null> {
  const type = request.headers.get("content-type") ?? "";
  if (!FORM_TYPES.test(type)) {
    throw new TypeError("form.parse(request): the request is not a form post (multipart or urlencoded).");
  }
  const bytes = await readLimited(request, limit);
  if (bytes === null) return null;
  return new Response(bytes, { headers: { "content-type": type } }).formData();
}
