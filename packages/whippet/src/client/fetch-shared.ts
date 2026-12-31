/**
 * What the server and the browser must compute the same way for a `fetch` line (decisions 0503 and 0504): its
 * payload key, its URL against `apiBase`, and the fields `pick` keeps. Pure functions, no DOM, no server APIs.
 */
import type { DurationString } from "../session/duration";

/**
 * The options of a `fetch` line, as its options object evaluates (decision 0502).
 *
 * @example
 * ```ts
 * // fetch posts: Post[] = "/api/posts", { lazy: true, default: [], timeout: "5s" }
 * const options: FetchOptions<Post[]> = { lazy: true, default: [], timeout: "5s" };
 * ```
 */
export interface FetchOptions<T = unknown> {
  /** `false`: the server renders `pending` and never runs this fetch; the browser runs it after load. */
  readonly server?: boolean;
  /** `true`: the server renders `pending` without waiting, and the browser fetches right after load. */
  readonly lazy?: boolean;
  /** `false`: nothing is fetched until `refresh()` is called. */
  readonly immediate?: boolean;
  /** The payload key; by default the component id, the line's name and the URL. */
  readonly key?: string;
  /** Only these fields of the JSON (of each item, for an array) are kept, on the server and in the browser. */
  readonly pick?: readonly string[];
  /** The data before the first answer, and after an error. */
  readonly default?: T;
  /** A refresh while a request runs: `"cancel"` aborts it and starts again, `"defer"` waits for it. */
  readonly dedupe?: "cancel" | "defer";
  /** Extra request headers. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Cookies: `"same-origin"` (the default), `"include"` (also to listed origins and forwarded on the server), `"omit"`. */
  readonly credentials?: "same-origin" | "include" | "omit";
  /**
   * How long the server may wait for this line while rendering, in seconds or as a duration string such as `"30s"`;
   * it replaces `fetch.timeout` (10 s by default). Requests the browser makes are not limited: a slow one only keeps
   * the line pending, and the limit would cost every page with a fetch line 15% more script (decision 0816).
   */
  readonly timeout?: number | DurationString;
}

/**
 * Why a fetch failed, as the payload and the template see it. Plain JSON, so it survives the payload.
 *
 * @example
 * ```ts
 * // @if posts.error
 * //   p Could not load posts ({posts.error.status}): {posts.error.message}
 * const error: FetchError = { status: 404, message: "Not Found" };
 * ```
 */
export interface FetchError {
  /** The HTTP status, or `0` when no answer came (network error, refused origin, not JSON). */
  readonly status: number;
  readonly message: string;
}

/** One result in the page's payload. */
export type PayloadEntry = { readonly data: unknown } | { readonly error: FetchError };

/** The id of the JSON tag that carries the payload and the allowed origins. */
export const PAYLOAD_ID = "whippet-data";

/**
 * The payload key of a fetch: `options.key`, or the component id, the line's name and the URL.
 *
 * @example
 * ```ts
 * payloadKey("app/pages/index", "posts", "/api/posts?page=1"); // "app/pages/index#posts#/api/posts?page=1"
 * ```
 */
export function payloadKey(id: string, name: string, url: string, key?: string): string {
  return key ?? `${id}#${name}#${url}`;
}

/**
 * The URL a fetch goes to: a URL with a scheme (or `//`) as written, anything else after `apiBase` when it is set.
 * The result may still be relative to the page.
 *
 * @example
 * ```ts
 * withBase("/posts", "https://api.example.com/v1"); // "https://api.example.com/v1/posts"
 * withBase("/posts", undefined); // "/posts"
 * ```
 */
export function withBase(url: string, apiBase: unknown): string {
  if (typeof apiBase !== "string" || apiBase === "" || /^[a-z][a-z\d+.-]*:|^\/\//i.test(url)) return url;
  return apiBase.replace(/\/+$/, "") + (url.startsWith("/") ? url : `/${url}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Keeps only `fields` of an object, or of each object in an array; other values are returned as they are.
 *
 * @example
 * ```ts
 * pick([{ id: 1, secret: "x" }], ["id"]); // [{ id: 1 }]
 * ```
 */
export function pick(data: unknown, fields: readonly string[] | undefined): unknown {
  if (fields === undefined) return data;
  const one = (value: unknown): unknown =>
    isRecord(value)
      ? Object.fromEntries(fields.filter((f) => Object.hasOwn(value, f)).map((f) => [f, value[f]]))
      : value;
  return Array.isArray(data) ? data.map(one) : one(data);
}

/**
 * Reads an options object defensively: anything that is not an object counts as no options.
 *
 * @example
 * ```ts
 * fetchOptions(null); // {}
 * ```
 */
export function fetchOptions(value: unknown): FetchOptions {
  // The compiler checked the names and literal values; the shapes it cannot see are checked where they are used.
  return isRecord(value) ? value : {};
}

/**
 * The text of a URL a `fetch` line computed: a string or a `URL`; anything else is no URL (`""`).
 *
 * @example
 * ```ts
 * urlText(new URL("https://a.test/x")); // "https://a.test/x"
 * ```
 */
export function urlText(value: unknown): string {
  return typeof value === "string" ? value : value instanceof URL ? value.href : "";
}

/** Seconds per duration unit, as the config's `parseDuration` reads them (decision 0816). */
const UNIT_SECONDS: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 };

/**
 * A line's `timeout` option in milliseconds: `undefined` when it is not set, `null` when it is not a duration. The
 * same grammar as the config's `parseDuration` (a test keeps them equal), written out here so the browser bundle
 * doesn't carry the config parser and its messages (decision 0816).
 *
 * @example
 * ```ts
 * timeoutMs("30s"); // 30000
 * ```
 */
export function timeoutMs(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value * 1000 : null;
  const match = typeof value === "string" ? /^(\d{1,9})([smhdw])$/.exec(value) : null;
  const seconds = match ? Number(match[1]) * (UNIT_SECONDS[match[2] ?? ""] ?? 0) : 0;
  return seconds > 0 ? seconds * 1000 : null;
}
