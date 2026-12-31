/**
 * Responses as JSON, so `cached()` can keep the `Response` an API handler returns and route rules can keep whole
 * pages (decision 0407). Headers that belong to one visitor or one connection are never kept.
 */

/**
 * A response stored in the cache.
 *
 * @example
 * ```ts
 * const stored: StoredResponse = { status: 200, headers: [["content-type", "text/plain"]], body: "hi", base64: false };
 * ```
 */
export interface StoredResponse {
  readonly status: number;
  readonly headers: readonly (readonly [string, string])[];
  readonly body: string;
  /** The body is base64 (binary types) rather than text. */
  readonly base64: boolean;
}

/**
 * Headers left out of stored responses: cookies and connection details belong to the request that produced them.
 * A response that sets a cookie is never stored at all (see {@link isStorable}).
 */
const PER_REQUEST = new Set(["set-cookie", "connection", "keep-alive", "transfer-encoding", "content-length", "date"]);

function isText(type: string): boolean {
  return /^text\/|json|xml|javascript|svg/.test(type);
}

/**
 * Whether a response may be cached at all: a `200` without `Set-Cookie` and without `Cache-Control: private` or
 * `no-store`.
 *
 * @example
 * ```ts
 * isStorable(new Response("x", { headers: { "set-cookie": "a=1" } })); // false
 * ```
 */
export function isStorable(response: Response): boolean {
  if (response.status !== 200 || response.headers.has("set-cookie")) return false;
  const control = response.headers.get("cache-control") ?? "";
  return !/\b(?:private|no-store)\b/i.test(control);
}

/**
 * Reads a response into its stored form. Consumes the body, so pass a clone when the response is still needed.
 *
 * @example
 * ```ts
 * const stored = await storeResponse(response.clone());
 * ```
 */
export async function storeResponse(response: Response): Promise<StoredResponse> {
  const type = response.headers.get("content-type") ?? "";
  const headers = [...response.headers].filter(([name]) => !PER_REQUEST.has(name.toLowerCase()));
  if (isText(type)) return { status: response.status, headers, body: await response.text(), base64: false };
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { status: response.status, headers, body: bytes.toBase64(), base64: true };
}

/**
 * Builds a fresh `Response` from its stored form; each call returns a new one, since a body is read only once.
 *
 * @example
 * ```ts
 * return restoreResponse(stored);
 * ```
 */
export function restoreResponse(stored: StoredResponse): Response {
  const body = stored.base64 ? Uint8Array.fromBase64(stored.body) : stored.body;
  return new Response(body, {
    status: stored.status,
    headers: stored.headers.map(([name, value]): [string, string] => [name, value]),
  });
}

/**
 * Whether a value read back from storage has the shape of a {@link StoredResponse}.
 *
 * @example
 * ```ts
 * if (isStoredResponse(value)) return restoreResponse(value);
 * ```
 */
export function isStoredResponse(value: unknown): value is StoredResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "status") === "number" &&
    Array.isArray(Reflect.get(value, "headers")) &&
    typeof Reflect.get(value, "body") === "string" &&
    typeof Reflect.get(value, "base64") === "boolean"
  );
}
