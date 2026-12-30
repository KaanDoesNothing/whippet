/**
 * Server-to-server requests to a provider: HTTPS only (except loopback, for local development and tests), a
 * timeout, and JSON answers checked to be objects. Errors never include response bodies or tokens, because they
 * end up in logs (decision 0243).
 */

/** How long one request to a provider may take before sign-in fails. */
const TIMEOUT_MS = 10_000;

/** Loopback hosts may use `http:`: nothing leaves the machine. */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * A sign-in failure with a short, fixed reason that is safe to log: no tokens, codes or response bodies.
 *
 * @example
 * ```ts
 * throw new OAuthError("state_mismatch");
 * ```
 */
export class OAuthError extends Error {
  /** A fixed reason such as `state_mismatch`, or `provider_error:access_denied`. */
  readonly reason: string;

  constructor(reason: string, options?: ErrorOptions) {
    super(`whippet-lang-oauth: ${reason}`, options);
    this.name = "OAuthError";
    this.reason = reason;
  }
}

/**
 * Parses `value` as an absolute URL that may carry credentials or codes: `https:`, or `http:` on a loopback host.
 * Throws with `what` in the message otherwise, so a mistyped endpoint stops the server at startup.
 *
 * @example
 * ```ts
 * secureUrl("https://github.com/login/oauth/authorize", "github({ authorizationUrl })");
 * ```
 */
export function secureUrl(value: string, what: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${what}: ${JSON.stringify(value)} is not an absolute URL.`);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK.has(url.hostname))) {
    throw new Error(`${what}: ${JSON.stringify(value)} must use https: (http: is allowed only for localhost).`);
  }
  if (url.username || url.password || url.hash) {
    throw new Error(`${what}: ${JSON.stringify(value)} must not contain credentials or a #fragment.`);
  }
  return url;
}

/** A JSON object as returned by a provider. Fields are checked where they are read. */
export type JsonObject = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Fetches `url` and returns its JSON body, which may be an array. Throws {@link OAuthError} with `reason` when
 * the request fails, times out, answers with an error status, or has an `error` field (GitHub's token endpoint
 * answers errors with 200). Only the status and a well-formed `error` code reach the reason, never the body.
 *
 * @example
 * ```ts
 * const emails = await fetchJsonValue("https://api.github.com/user/emails", { headers }, "profile_failed");
 * ```
 */
export async function fetchJsonValue(url: URL | string, init: RequestInit, reason: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new OAuthError(`${reason}:network`, { cause: error });
  }
  const status = `status_${response.status.toString()}`;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new OAuthError(`${reason}:${status}`);
  }
  if (!response.ok || (isObject(body) && "error" in body)) {
    const error = isObject(body) ? body.error : undefined;
    const code = typeof error === "string" && /^[\w.-]{1,64}$/.test(error) ? error : "unknown";
    throw new OAuthError(`${reason}:${response.ok ? code : `${status}_${code}`}`);
  }
  return body;
}

/**
 * Like {@link fetchJsonValue}, for answers that must be a JSON object.
 *
 * @example
 * ```ts
 * const metadata = await fetchJson(`${issuer}/.well-known/openid-configuration`, {}, "discovery_failed");
 * ```
 */
export async function fetchJson(url: URL | string, init: RequestInit, reason: string): Promise<JsonObject> {
  const body = await fetchJsonValue(url, init, reason);
  if (!isObject(body)) throw new OAuthError(`${reason}:not_an_object`);
  return body;
}

/**
 * Reads an optional string field.
 *
 * @example
 * ```ts
 * const email = stringField(profile, "email"); // string | null
 * ```
 */
export function stringField(json: JsonObject, key: string): string | null {
  const value = json[key];
  return typeof value === "string" ? value : null;
}
