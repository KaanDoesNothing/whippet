/**
 * The `fetch` config option and the SPA build flag (decisions 0503, 0506 and 0507). `fetch: { origins }` lists the
 * other origins `fetch` lines may reach; the page's own origin and `runtimeConfig.public.apiBase`'s are always
 * allowed. The list is checked on the server, in the browser, and added to the policy's `connect-src`.
 */

/**
 * The `fetch` option of `defineConfig`.
 *
 * @example
 * ```ts
 * const fetch: FetchConfigOptions = { origins: ["https://api.example.com"] };
 * ```
 */
export interface FetchConfigOptions {
  /** Origins other than the page's own that `fetch` lines may call, such as `"https://api.example.com"`. */
  readonly origins?: readonly string[];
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
