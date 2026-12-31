/**
 * Route rules at request time (decisions 0411 to 0414): redirects and CORS preflights answered before routing,
 * headers added to every response, and whole responses of pages and server routes cached in storage.
 */
import { cachedValue, pageGroup, requestKey, type CacheState } from "../storage/cached";
import { isStorable, isStoredResponse, restoreResponse, storeResponse } from "../storage/response";
import type { Storage } from "../storage/storage";
import type { ResolvedCache, ResolvedCors, ResolvedRule, RouteRuleTable } from "./config";
import { restOf } from "./match";
import { indexTags, tagsOf } from "../server/cache-tags";

/** The header that says how a cached route was answered: `HIT`, `STALE`, `MISS` or `BYPASS`. */
export const CACHE_HEADER = "x-whippet-cache";

/** Marks HTML with a live component: its signed snapshot belongs to one visitor and expires (decision 0181). */
const SNAPSHOT = 'data-whippet="';

/**
 * The redirect target of `rule` for `path`: a `to` ending in `/**` gets the rest of the path the pattern's `**`
 * matched. The query string is kept. Never protocol-relative, so a crafted path cannot leave the site.
 *
 * @example
 * ```ts
 * redirectTarget({ to: "/new/**", status: 307, pattern: compilePattern("/old/**") }, new URL("http://x/old/a?b=1"));
 * // "/new/a?b=1"
 * ```
 */
export function redirectTarget(redirect: NonNullable<ResolvedRule["redirect"]>, url: URL): string {
  let to = redirect.to;
  if (to.endsWith("/**")) {
    // `URL` already turned `\` into `/`; empty segments were dropped by restOf, so the rest never starts `//`.
    to = to.slice(0, -3) + restOf(redirect.pattern, url.pathname).replaceAll("\\", "%5C");
    if (to === "") to = "/";
  }
  if (url.search !== "" && !to.includes("?")) to += url.search;
  return to;
}

function allowedOrigin(cors: ResolvedCors, origin: string | null): string | null {
  if (cors.origin === "*") return cors.credentials && origin !== null ? origin : "*";
  return origin !== null && cors.origin.includes(origin) ? origin : null;
}

/**
 * The CORS headers of a response to `request`, or `null` when its origin is not allowed.
 *
 * @example
 * ```ts
 * corsHeaders(cors, request); // { "access-control-allow-origin": "*" }
 * ```
 */
export function corsHeaders(cors: ResolvedCors, request: Request): Record<string, string> | null {
  const origin = allowedOrigin(cors, request.headers.get("origin"));
  if (origin === null) return null;
  const headers: Record<string, string> = { "access-control-allow-origin": origin };
  if (origin !== "*") headers.vary = "Origin";
  if (cors.credentials) headers["access-control-allow-credentials"] = "true";
  if (cors.exposeHeaders.length > 0) headers["access-control-expose-headers"] = cors.exposeHeaders.join(", ");
  return headers;
}

function preflight(cors: ResolvedCors, request: Request): Response {
  const headers = corsHeaders(cors, request);
  // A preflight from an origin that is not allowed gets no CORS headers, so the browser refuses the request.
  if (headers === null) return new Response(null, { status: 204 });
  headers["access-control-allow-methods"] = cors.methods.join(", ");
  const asked = request.headers.get("access-control-request-headers");
  const allow = cors.allowHeaders === null ? asked : cors.allowHeaders.join(", ");
  if (allow !== null && allow !== "") headers["access-control-allow-headers"] = allow;
  headers["access-control-max-age"] = String(cors.maxAge);
  headers.vary = "Origin, Access-Control-Request-Method, Access-Control-Request-Headers";
  return new Response(null, { status: 204, headers });
}

/**
 * The rules hook, run for every request before routing: answers redirects and CORS preflights, and adds the
 * rules' headers and CORS headers to `responseHeaders` (Elysia's `set.headers`). `pathOf` maps a request path to
 * the path rules match, such as the path without its locale prefix.
 *
 * @example
 * ```ts
 * plugin.onRequest(({ request, set }) => rulesHook(table, request, set.headers) ?? undefined);
 * ```
 */
export function rulesHook(
  table: RouteRuleTable,
  request: Request,
  responseHeaders: Record<string, unknown>,
  pathOf: (path: string) => string = (path) => path,
): Response | null {
  const url = new URL(request.url);
  const rule = matchRule(table, url.pathname, pathOf);
  if (rule.redirect !== undefined) {
    return new Response(null, {
      status: rule.redirect.status,
      headers: { location: redirectTarget(rule.redirect, url) },
    });
  }
  const isPreflight =
    request.method === "OPTIONS" &&
    request.headers.has("origin") &&
    request.headers.has("access-control-request-method");
  if (rule.cors && isPreflight) return preflight(rule.cors, request);
  Object.assign(responseHeaders, rule.headers);
  const cors = rule.cors ? corsHeaders(rule.cors, request) : null;
  if (cors !== null) Object.assign(responseHeaders, cors);
  return null;
}

/**
 * The merged rule for a request path: rules for the path as requested, and with i18n for the path without its
 * locale prefix, so `/blog/**` covers `/de/blog/...` too. The path as requested wins.
 *
 * @example
 * ```ts
 * matchRule(table, "/de/blog/hello", stripLocale);
 * ```
 */
export function matchRule(table: RouteRuleTable, path: string, pathOf: (path: string) => string): ResolvedRule {
  const plain = pathOf(path);
  if (plain === path) return table.match(path);
  const base = table.match(plain);
  const own = table.match(path);
  return { ...base, ...own, headers: { ...base.headers, ...own.headers } };
}

/**
 * Whether a request is personal: it carries an `Authorization` header or a cookie not named in `ignoreCookies`.
 * Personal requests are never answered from the cache and their responses never stored (decision 0413).
 *
 * @example
 * ```ts
 * isPersonalRequest(new Request("http://x/", { headers: { cookie: "_ga=1" } }), ["_ga"]); // false
 * ```
 */
export function isPersonalRequest(request: Request, ignoreCookies: readonly string[]): boolean {
  if (request.headers.has("authorization")) return true;
  const cookie = request.headers.get("cookie");
  if (cookie === null) return false;
  return cookie
    .split(";")
    .map((part) => part.split("=")[0]?.trim() ?? "")
    .some((name) => name !== "" && !ignoreCookies.includes(name));
}

/**
 * Options of {@link answerCached}.
 *
 * @example
 * ```ts
 * const options: AnswerCachedOptions = { store: storage("cache"), buildId: "abc", wroteCookie: () => false };
 * ```
 */
export interface AnswerCachedOptions {
  readonly store: Storage;
  /** Entries of another build are never served: templates may have changed. */
  readonly buildId: string;
  /** Whether handling the request set a cookie through Elysia's cookie jar (a session, a flash message). */
  readonly wroteCookie: () => boolean;
  readonly log?: (error: unknown, key: string) => void;
  /**
   * Whether the request's host is part of the key: without `site.url` a page may depend on the `Host` header (its
   * own origin for `fetch` lines, absolute links), so two hosts never share an entry (decision 0817).
   */
  readonly byHost?: boolean;
}

function withState(response: Response, state: CacheState): Response {
  const headers = new Headers(response.headers);
  headers.set(CACHE_HEADER, state.toUpperCase());
  if (state === "bypass") headers.set("cache-control", "private, no-store");
  else headers.append("vary", "Cookie, Authorization");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Answers a `GET` from the route-rule cache when `cache` applies, else by `compute`. Stores only a `200` HTML or
 * JSON response without `Set-Cookie`, made for a request without credentials, and never a page with a live
 * component: its snapshot is signed for one identity and expires (decision 0414). Other responses get
 * `Cache-Control: private, no-store`, so no shared cache downstream keeps them either.
 *
 * @example
 * ```ts
 * return answerCached(rule.cache, request, () => answerPage(entry, input), { store, buildId, wroteCookie });
 * ```
 */
export async function answerCached(
  cache: ResolvedCache | null | undefined,
  request: Request,
  compute: () => Promise<Response>,
  options: AnswerCachedOptions,
): Promise<Response> {
  if (cache === null || cache === undefined || (request.method !== "GET" && request.method !== "HEAD")) {
    return compute();
  }
  if (isPersonalRequest(request, cache.ignoreCookies)) return withState(await compute(), "bypass");
  const url = new URL(request.url);
  const host = options.byHost === true ? `${url.host}\n` : "";
  const variant = Bun.hash(
    `${options.buildId}\n${host}${requestKey(new Request(url, { method: "GET", headers: request.headers }), cache.varies)}`,
  );
  const key = `pages:${pageGroup(url.pathname)}:${variant.toString(36)}`;
  // The fresh response of this request, when it could not be stored; it is still the right answer for it.
  const fresh: { response: Response | null } = { response: null };
  const render = async (): Promise<unknown> => {
    const response = await compute();
    const type = response.headers.get("content-type") ?? "";
    if (!isStorable(response) || options.wroteCookie() || !/^(?:text\/html|application\/json)\b/.test(type)) {
      fresh.response = response;
      return null;
    }
    const stored = await storeResponse(response.clone());
    if (stored.body.includes(SNAPSHOT)) {
      fresh.response = response;
      return null;
    }
    // So purging one of its tags finds it (decision 0744).
    await indexTags(options.store, key, tagsOf(response));
    return stored;
  };
  const { value, state } = await cachedValue(options.store, key, render, {
    maxAge: cache.maxAge,
    swr: cache.swr,
    staleMaxAge: cache.staleMaxAge,
    // HEAD answers have no body worth keeping; only a GET fills the cache.
    shouldStore: (stored) => stored !== null && request.method === "GET",
    name: "page",
    ...(options.log === undefined ? {} : { log: options.log }),
  });
  if (fresh.response !== null) return withState(fresh.response, "bypass");
  if (isStoredResponse(value)) return withState(restoreResponse(value), state);
  // Another request's render was shared and could not be stored; render this one on its own.
  return withState(await compute(), "bypass");
}
