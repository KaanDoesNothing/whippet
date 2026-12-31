/**
 * Refuses cross-site requests that could change state (decision 0102). Browsers attach cookies to cross-site
 * form posts, so without this check another site could submit a form to the app as the signed-in user.
 */

/**
 * The plugin's `crossSite` option.
 *
 * @example
 * ```ts
 * const crossSite: CrossSiteOptions = {
 *   allowOrigins: ["https://admin.example.com"],
 *   skip: (request) => new URL(request.url).pathname.startsWith("/webhooks/"),
 * };
 * ```
 */
export interface CrossSiteOptions {
  /** Other origins (scheme, host and port) whose pages may send requests, for example a sibling subdomain. */
  readonly allowOrigins?: readonly string[];
  /** Requests for which the check is skipped, such as webhooks signed by their sender. */
  readonly skip?: (request: Request) => boolean;
}

/** Methods that must not change state, so they need no check. `OPTIONS` is a CORS preflight. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function normaliseOrigin(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    url = new URL("invalid:");
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.origin !== origin.replace(/\/$/, "")) {
    throw new Error(
      `whippet: crossSite.allowOrigins: ${JSON.stringify(origin)} must be an origin such as ` +
        `"https://admin.example.com", without a path.`,
    );
  }
  return url.origin;
}

function sameHost(origin: string, requestUrl: string): boolean {
  try {
    return new URL(origin).host === new URL(requestUrl).host;
  } catch {
    return false; // `Origin: null` (sandboxed frames, some redirects) and malformed values.
  }
}

/**
 * Builds the check. It returns a 403 response for a request to refuse, and `undefined` otherwise:
 *
 * 1. `GET`, `HEAD` and `OPTIONS` pass (unless `methods` is `"all"`), as do skipped requests and those from an
 *    allowed origin.
 * 2. With `Sec-Fetch-Site` (every current browser sends it), only `same-origin` and `none` (typed in the address
 *    bar, bookmarks) pass. `same-site` is refused too: a sibling subdomain may be run by someone else.
 * 3. Without it, a request without `Origin` passes (it did not come from a browser page), and one with `Origin`
 *    passes when its host equals the request's host.
 *
 * @example
 * ```ts
 * const check = crossSiteCheck({ allowOrigins: ["https://admin.example.com"] });
 * app.onRequest(({ request }) => check(request));
 * ```
 */
export function crossSiteCheck(
  options: CrossSiteOptions = {},
  methods: "unsafe" | "all" = "unsafe",
): (request: Request) => Response | undefined {
  const allowed = new Set((options.allowOrigins ?? []).map(normaliseOrigin));
  const { skip } = options;
  return (request) => {
    // `"all"` checks GET too: a WebSocket upgrade is a GET that opens a channel which can change state (0427).
    if ((methods === "unsafe" && SAFE_METHODS.has(request.method)) || skip?.(request)) return undefined;
    const origin = request.headers.get("origin");
    if (origin !== null && allowed.has(origin)) return undefined;
    const site = request.headers.get("sec-fetch-site");
    if (site !== null) return site === "same-origin" || site === "none" ? undefined : refuse();
    if (origin === null || sameHost(origin, request.url)) return undefined;
    return refuse();
  };
}

function refuse(): Response {
  return new Response("Cross-site request refused.", {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
