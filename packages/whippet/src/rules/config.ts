/**
 * The `routeRules` option (decisions 0410 to 0414): per-path redirects, headers, CORS, caching and prerendering,
 * checked at startup and merged per request from every matching pattern.
 */
import { parseDuration, type DurationString } from "../session/duration";
import { bySpecificity, compilePattern, matchesPattern, type Pattern } from "./match";

/**
 * CORS for matching paths (decision 0412).
 *
 * @example
 * ```ts
 * const cors: CorsOptions = { origin: ["https://app.example.com"], credentials: true };
 * ```
 */
export interface CorsOptions {
  /** Allowed origins: `"*"` (the default) or a list of exact origins such as `"https://example.com"`. */
  readonly origin?: "*" | readonly string[];
  /** Allowed methods in a preflight. Defaults to GET, HEAD, POST, PUT, PATCH and DELETE. */
  readonly methods?: readonly string[];
  /** Allowed request headers. Defaults to the ones the preflight asks for. */
  readonly allowHeaders?: readonly string[];
  /** Response headers scripts may read. None by default. */
  readonly exposeHeaders?: readonly string[];
  /** Allow cookies and `Authorization`. Needs a list of origins, never `"*"`. Defaults to `false`. */
  readonly credentials?: boolean;
  /** How long a browser may keep a preflight answer: seconds or a string such as `"10m"`. Defaults to 0. */
  readonly maxAge?: number | DurationString;
}

/**
 * Whole-response caching for matching paths (decision 0413).
 *
 * @example
 * ```ts
 * const cache: CacheRule = { maxAge: "10m", swr: true, ignoreCookies: ["_ga"] };
 * ```
 */
export interface CacheRule {
  /** How long a cached response stays fresh. Defaults to 60 seconds. */
  readonly maxAge?: number | DurationString;
  /** Serve a stale response at once and render a fresh one in the background. Defaults to `true`. */
  readonly swr?: boolean;
  /** How long a stale response may still be served. Without limit by default. */
  readonly staleMaxAge?: number | DurationString;
  /** Request headers that change the response, added to the cache key, such as `["accept-language"]`. */
  readonly varies?: readonly string[];
  /**
   * Cookies that do not make a request personal, such as analytics cookies. Any other cookie, or an
   * `Authorization` header, means the request is answered fresh and never cached.
   */
  readonly ignoreCookies?: readonly string[];
}

/**
 * Settings for the paths that match one pattern of `routeRules`.
 *
 * @example
 * ```ts
 * const rule: RouteRule = { swr: "10m", headers: { "x-section": "blog" } };
 * ```
 */
export interface RouteRule {
  /** Redirect: a path or URL (307), or `{ to, status }`. A `to` ending in `/**` keeps the rest of the path. */
  readonly redirect?: string | { readonly to: string; readonly status?: 301 | 302 | 303 | 307 | 308 };
  /** Response headers. A response that sets the same header itself keeps its own value. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Answer CORS preflights and add CORS headers: `true` for any origin without credentials, or options. */
  readonly cors?: boolean | CorsOptions;
  /** Cache GET responses for this many seconds (or `"10m"`), serving stale while revalidating. */
  readonly swr?: true | number | DurationString;
  /** Incremental regeneration: like `swr`, and `true` keeps the page until the next build or `invalidate()`. */
  readonly isr?: true | number | DurationString;
  /** Cache options, or `false` to turn off caching that a broader pattern turned on. */
  readonly cache?: false | CacheRule;
  /** Prerender matching pages in `whippet build` (`true`), or never (`false`). */
  readonly prerender?: boolean;
  /**
   * `"client"`: the server renders only the page's shell and its `fetch` lines load in the browser (decision 0506);
   * `"server"` turns that off again for a narrower pattern.
   */
  readonly render?: "server" | "client";
  /** Nuxt's name for `render`: `ssr: false` is `render: "client"`, `ssr: true` is `render: "server"`. */
  readonly ssr?: boolean;
  /**
   * Cache tags of matching responses (decision 0743), sent as `Surrogate-Key` and `Cache-Tag` with the names of
   * the models the request read, when the config has `cdn`. `invalidate("posts")` purges every page tagged
   * `posts`. Tags of all matching patterns add up; such pages are rendered whole, never streamed.
   */
  readonly tags?: readonly string[];
}

/**
 * The `routeRules` option: settings by path pattern.
 *
 * @example
 * ```ts
 * const routeRules: RouteRules = {
 *   "/blog/**": { swr: 600 },
 *   "/old": { redirect: { to: "/new", status: 301 } },
 *   "/api/**": { cors: true },
 * };
 * ```
 */
export type RouteRules = Readonly<Record<string, RouteRule>>;

/** CORS settings after defaults. */
export interface ResolvedCors {
  readonly origin: "*" | readonly string[];
  readonly methods: readonly string[];
  readonly allowHeaders: readonly string[] | null;
  readonly exposeHeaders: readonly string[];
  readonly credentials: boolean;
  readonly maxAge: number;
}

/** Cache settings after defaults; `maxAge` is `null` for `isr: true`. */
export interface ResolvedCache {
  readonly maxAge: number | null;
  readonly swr: boolean;
  readonly staleMaxAge: number | null;
  readonly varies: readonly string[];
  readonly ignoreCookies: readonly string[];
}

/**
 * The merged settings for one path. A field is absent when no matching rule sets it; `cache` and `cors` are
 * `null` when the most specific rule that names them turns them off.
 *
 * @example
 * ```ts
 * const rule: ResolvedRule = { headers: {}, cache: null };
 * ```
 */
export interface ResolvedRule {
  readonly redirect?: { readonly to: string; readonly status: number; readonly pattern: Pattern };
  readonly headers: Readonly<Record<string, string>>;
  readonly cors?: ResolvedCors | null;
  readonly cache?: ResolvedCache | null;
  readonly prerender?: boolean;
  readonly render?: "server" | "client";
  readonly tags?: readonly string[];
}

interface CompiledRule {
  readonly pattern: Pattern;
  readonly rule: Omit<ResolvedRule, "redirect" | "headers"> & {
    readonly redirect?: { readonly to: string; readonly status: number };
    readonly headers?: Readonly<Record<string, string>>;
  };
}

const KNOWN = new Set(["redirect", "headers", "cors", "swr", "isr", "cache", "prerender", "render", "ssr", "tags"]);
const STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];

function fail(pattern: string, problem: string): never {
  throw new TypeError(`whippet: routeRules[${JSON.stringify(pattern)}]: ${problem}`);
}

function strings(pattern: string, name: string, value: unknown): readonly string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    return fail(pattern, `\`${name}\` must be an array of strings.`);
  }
  return value;
}

function duration(pattern: string, name: string, value: unknown): number {
  if (typeof value !== "number" && typeof value !== "string") {
    return fail(pattern, `\`${name}\` must be seconds or a string such as "10m".`);
  }
  return parseDuration(value, `routeRules[${JSON.stringify(pattern)}].${name}`);
}

function corsOf(pattern: string, value: unknown): ResolvedCors | null {
  if (value === false) return null;
  const options: object = value === true ? {} : typeof value === "object" && value !== null ? value : {};
  if (value !== true && (typeof value !== "object" || value === null)) {
    return fail(pattern, "`cors` must be true, false or an object of options.");
  }
  const origin: unknown = Reflect.get(options, "origin") ?? "*";
  const credentials: unknown = Reflect.get(options, "credentials") ?? false;
  if (origin !== "*") strings(pattern, "cors.origin", origin);
  if (typeof credentials !== "boolean") return fail(pattern, "`cors.credentials` must be true or false.");
  if (credentials && origin === "*") {
    return fail(
      pattern,
      '`cors.credentials` needs a list of origins, not "*". Name the origins that may send cookies.',
    );
  }
  const list = (name: string, fallback: readonly string[] | null): readonly string[] | null => {
    const field: unknown = Reflect.get(options, name);
    return field === undefined ? fallback : strings(pattern, `cors.${name}`, field);
  };
  const maxAge: unknown = Reflect.get(options, "maxAge");
  return {
    // Checked by `strings` above when it is not "*".
    origin: origin === "*" ? "*" : (origin as readonly string[]),
    methods: list("methods", DEFAULT_METHODS) ?? DEFAULT_METHODS,
    allowHeaders: list("allowHeaders", null),
    exposeHeaders: list("exposeHeaders", []) ?? [],
    credentials,
    maxAge: maxAge === undefined ? 0 : duration(pattern, "cors.maxAge", maxAge),
  };
}

function cacheOf(pattern: string, rule: object): ResolvedCache | null | undefined {
  const cache: unknown = Reflect.get(rule, "cache");
  const swr: unknown = Reflect.get(rule, "swr");
  const isr: unknown = Reflect.get(rule, "isr");
  if (cache === false) return null;
  if (cache !== undefined && (typeof cache !== "object" || cache === null)) {
    return fail(pattern, '`cache` must be false or an object such as { maxAge: "10m" }.');
  }
  const options: object = typeof cache === "object" ? cache : {};
  if (cache === undefined && swr === undefined && isr === undefined) return undefined;
  const field = (name: string): unknown => Reflect.get(options, name);
  let maxAge: number | null = field("maxAge") === undefined ? 60 : duration(pattern, "cache.maxAge", field("maxAge"));
  if (isr !== undefined) maxAge = isr === true ? null : duration(pattern, "isr", isr);
  else if (swr !== undefined && swr !== true) maxAge = duration(pattern, "swr", swr);
  const staleMaxAge = field("staleMaxAge");
  const swrOption = field("swr");
  if (swrOption !== undefined && typeof swrOption !== "boolean")
    return fail(pattern, "`cache.swr` must be true or false.");
  return {
    maxAge,
    swr: swrOption ?? true,
    staleMaxAge: staleMaxAge === undefined ? null : duration(pattern, "cache.staleMaxAge", staleMaxAge),
    varies: field("varies") === undefined ? [] : strings(pattern, "cache.varies", field("varies")),
    ignoreCookies:
      field("ignoreCookies") === undefined ? [] : strings(pattern, "cache.ignoreCookies", field("ignoreCookies")),
  };
}

function redirectOf(pattern: string, value: unknown): { readonly to: string; readonly status: number } {
  const to: unknown =
    typeof value === "string"
      ? value
      : typeof value === "object" && value !== null
        ? Reflect.get(value, "to")
        : undefined;
  const status: unknown = typeof value === "object" && value !== null ? (Reflect.get(value, "status") ?? 307) : 307;
  if (typeof to !== "string" || to === "") {
    return fail(pattern, '`redirect` must be a path or URL, or { to, status }. Write redirect: "/new".');
  }
  if (typeof status !== "number" || !STATUSES.has(status)) {
    return fail(pattern, "`redirect.status` must be 301, 302, 303, 307 or 308.");
  }
  return { to, status };
}

function headersOf(pattern: string, value: unknown): Readonly<Record<string, string>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(pattern, "`headers` must be an object of header names and string values.");
  }
  const headers: Record<string, string> = {};
  for (const [name, field] of Object.entries(value)) {
    if (typeof field !== "string") return fail(pattern, `\`headers.${name}\` must be a string.`);
    headers[name.toLowerCase()] = field;
  }
  return headers;
}

function compileRule(source: string, value: unknown): CompiledRule {
  const pattern = compilePattern(source);
  if (typeof value !== "object" || value === null) return fail(source, "must be an object of settings.");
  for (const key of Object.keys(value)) {
    if (!KNOWN.has(key)) {
      return fail(
        source,
        `unknown setting \`${key}\`. Use redirect, headers, cors, swr, isr, cache, prerender, render or tags.`,
      );
    }
  }
  const render = renderOf(source, value);
  const prerender: unknown = Reflect.get(value, "prerender");
  if (prerender !== undefined && typeof prerender !== "boolean")
    return fail(source, "`prerender` must be true or false.");
  const redirect: unknown = Reflect.get(value, "redirect");
  const headers: unknown = Reflect.get(value, "headers");
  const cors: unknown = Reflect.get(value, "cors");
  const cache = cacheOf(source, value);
  const tags: unknown = Reflect.get(value, "tags");
  if (tags !== undefined) strings(source, "tags", tags);
  return {
    pattern,
    rule: {
      ...(redirect === undefined ? {} : { redirect: redirectOf(source, redirect) }),
      ...(headers === undefined ? {} : { headers: headersOf(source, headers) }),
      ...(cors === undefined ? {} : { cors: corsOf(source, cors) }),
      ...(cache === undefined ? {} : { cache }),
      ...(prerender === undefined ? {} : { prerender }),
      ...(render === undefined ? {} : { render }),
      // Checked by `strings` above.
      ...(tags === undefined ? {} : { tags: tags as readonly string[] }),
    },
  };
}

/** `render`, or Nuxt's `ssr` as its alias (decision 0506); both at once must agree. */
function renderOf(source: string, value: object): "server" | "client" | undefined {
  const render: unknown = Reflect.get(value, "render");
  const ssr: unknown = Reflect.get(value, "ssr");
  if (render !== undefined && render !== "server" && render !== "client") {
    return fail(source, '`render` must be "server" or "client".');
  }
  if (ssr !== undefined && typeof ssr !== "boolean")
    return fail(source, '`ssr` must be true or false (`ssr: false` is `render: "client"`).');
  const fromSsr = ssr === undefined ? undefined : ssr ? "server" : "client";
  if (render !== undefined && fromSsr !== undefined && render !== fromSsr) {
    return fail(source, '`ssr` and `render` disagree. Keep `render: "client"` or `render: "server"` only.');
  }
  return render ?? fromSsr;
}

/**
 * Compiled route rules: `match(path)` merges every matching rule, most specific last.
 *
 * @example
 * ```ts
 * const rules: RouteRuleTable = compileRouteRules({ "/blog/**": { swr: 600 } });
 * rules.match("/blog/hello").cache?.maxAge; // 600
 * ```
 */
export interface RouteRuleTable {
  readonly empty: boolean;
  readonly match: (path: string) => ResolvedRule;
  /** Patterns whose rule says `prerender: true`, and those that say `false`. */
  readonly prerender: { readonly include: readonly Pattern[]; readonly exclude: readonly Pattern[] };
}

/**
 * Checks and compiles the `routeRules` option. Throws a `routeRules[...]: ...` error for anything it
 * cannot use, so a typo stops startup.
 *
 * @example
 * ```ts
 * const rules = compileRouteRules({ "/old": { redirect: "/new" } });
 * ```
 */
export function compileRouteRules(config: unknown): RouteRuleTable {
  if (config !== undefined && (typeof config !== "object" || config === null || Array.isArray(config))) {
    throw new TypeError(
      'whippet: routeRules: must be an object of patterns. Write routeRules: { "/blog/**": { swr: 600 } }.',
    );
  }
  const compiled = Object.entries(config ?? {})
    .map(([source, value]) => compileRule(source, value))
    .sort((a, b) => bySpecificity(a.pattern, b.pattern));
  const match = (path: string): ResolvedRule => {
    let merged: ResolvedRule = { headers: {} };
    for (const { pattern, rule } of compiled) {
      if (!matchesPattern(pattern, path)) continue;
      const { redirect, headers, tags, ...rest } = rule;
      // Tags add up: a page under `/blog/**` and `/blog/news/**` carries the tags of both (decision 0743).
      const allTags = tags === undefined ? merged.tags : [...new Set([...(merged.tags ?? []), ...tags])];
      merged = {
        ...merged,
        ...rest,
        ...(allTags === undefined ? {} : { tags: allTags }),
        headers: { ...merged.headers, ...headers },
        ...(redirect === undefined ? {} : { redirect: { ...redirect, pattern } }),
      };
    }
    return merged;
  };
  return {
    empty: compiled.length === 0,
    match,
    prerender: {
      include: compiled.filter((entry) => entry.rule.prerender === true).map((entry) => entry.pattern),
      exclude: compiled.filter((entry) => entry.rule.prerender === false).map((entry) => entry.pattern),
    },
  };
}
