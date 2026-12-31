/**
 * The `fetch` config option and the SPA build flag (decisions 0503, 0506, 0507 and 0816). `fetch: { origins }` lists
 * the other origins `fetch` lines may reach; the page's own origin and `runtimeConfig.public.apiBase`'s are always
 * allowed. The list is checked on the server, in the browser, and added to the policy's `connect-src`. `timeout`
 * and `maxSize` bound how long a server-side line may wait and how much it may read.
 */
import { parseSize, type SizeString } from "./server/size";
import { parseDuration, type DurationString } from "./session/duration";

/**
 * The `fetch` option of `defineConfig`.
 *
 * @example
 * ```ts
 * const fetch: FetchConfigOptions = { origins: ["https://api.example.com"], timeout: "5s", maxSize: "1mb" };
 * ```
 */
export interface FetchConfigOptions {
  /** Origins other than the page's own that `fetch` lines may call, such as `"https://api.example.com"`. */
  readonly origins?: readonly string[];
  /**
   * How long a server-side `fetch` line may wait for its answer, body included, before it fails with an error.
   * Seconds or a duration string. Default `10` (decision 0816). A line's own `timeout` option wins.
   */
  readonly timeout?: number | DurationString;
  /** The largest answer a server-side `fetch` line reads; a larger one is an error. Default `"5mb"` (decision 0816). */
  readonly maxSize?: number | SizeString;
}

/**
 * The limits of server-side `fetch` lines, in milliseconds and bytes.
 *
 * @example
 * ```ts
 * const limits: FetchLimits = { timeout: 10_000, maxSize: 5 * 1024 * 1024 };
 * ```
 */
export interface FetchLimits {
  readonly timeout: number;
  readonly maxSize: number;
}

/** Ten seconds: longer than a healthy API takes, short enough that a stuck one does not hold the page for long. */
export const DEFAULT_FETCH_TIMEOUT = 10;
/** Five MiB: far above a page's data, far below what would strain the server's memory or the page's payload. */
export const DEFAULT_FETCH_MAX_SIZE = 5 * 1024 * 1024;

/**
 * Checks `fetch.timeout` and `fetch.maxSize` and returns them in milliseconds and bytes, with the defaults.
 *
 * @example
 * ```ts
 * fetchLimits({ timeout: "30s" }); // { timeout: 30000, maxSize: 5242880 }
 * ```
 */
export function fetchLimits(option: FetchConfigOptions | undefined): FetchLimits {
  return {
    timeout: parseDuration(option?.timeout ?? DEFAULT_FETCH_TIMEOUT, "fetch.timeout") * 1000,
    maxSize: parseSize(option?.maxSize ?? DEFAULT_FETCH_MAX_SIZE, "fetch.maxSize"),
  };
}

/** Set by `whippet build --static --spa` for its prerender pass: every page renders as a shell (decision 0508). */
export const SPA_ENV = "WHIPPET_SPA";

/**
 * Checks the option and returns the allowed origins, with `apiBase`'s origin when it is absolute. Throws
 * `whippet: fetch.origins: ...` for anything that is not an origin.
 *
 * @example
 * ```ts
 * fetchOrigins({ origins: ["https://api.example.com/"] }, "/api"); // ["https://api.example.com"]
 * ```
 */
export function fetchOrigins(option: FetchConfigOptions | undefined, apiBase: unknown): string[] {
  const origins: string[] = [];
  const list: unknown = option?.origins ?? [];
  if (!Array.isArray(list)) {
    throw new TypeError(
      'whippet: fetch.origins: must be a list of origins. Write origins: ["https://api.example.com"].',
    );
  }
  for (const item of list as unknown[]) {
    let url: URL | null;
    try {
      url = typeof item === "string" ? new URL(item) : null;
    } catch {
      url = null;
    }
    if (url === null || (url.protocol !== "https:" && url.protocol !== "http:") || url.pathname.length > 1) {
      throw new TypeError(
        `whippet: fetch.origins: ${JSON.stringify(item)} is not an origin. Write the scheme and host only, as in "https://api.example.com".`,
      );
    }
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  if (typeof apiBase === "string" && /^https?:\/\//i.test(apiBase)) {
    const origin = new URL(apiBase).origin;
    if (!origins.includes(origin)) origins.push(origin);
  }
  return origins;
}
