/**
 * `.vercel/output/config.json` and the function's `.vc-config.json` for `whippet build --preset vercel` (decision
 * 0780), as plain data from plain inputs.
 *
 * Routing: Vercel looks for a static file first (`handle: "filesystem"`), and everything else goes to the one
 * function, which answers as `whippet start` does. The `hit` phase only applies to static files, so their headers
 * (security headers, immutable caching of hashed files, `headers` of route rules) are added there and never
 * touch the function's own responses, which already carry them.
 */
import { compilePattern, bySpecificity, type Pattern } from "../../rules/match";
import { compileRouteRules } from "../../rules/config";
import type { VercelCron } from "./crons";
import { FORM_COOKIES } from "../../forms/flash";

/** The function's name in `functions/`; the catch-all route sends every miss to it. */
export const FUNCTION_NAME = "__whippet";

/** Folders under `/_whippet/` whose file names carry a content hash, so they never change. */
export const IMMUTABLE_DIRS = ["_whippet/styles", "_whippet/assets", "_whippet/client"] as const;

/** What Vercel supports for functions today: `bunVersion` in vercel.json takes `1.x` and `1.4.x` (decision 0780). */
export const BUN_VERSIONS = ["1.x", "1.4.x"] as const;

/**
 * A Bun release line Vercel runs functions on.
 *
 * @example
 * ```ts
 * const version: BunVersion = "1.4.x";
 * ```
 */
export type BunVersion = (typeof BUN_VERSIONS)[number];

/**
 * A route of config.json: a handle marker or a source route.
 *
 * @example
 * ```ts
 * const routes: VercelRoute[] = [{ handle: "filesystem" }, { src: "^/(.*)$", dest: "/__whippet" }];
 * ```
 */
export type VercelRoute =
  | { readonly handle: "filesystem" | "hit" }
  | {
      readonly src: string;
      readonly dest?: string;
      readonly headers?: Readonly<Record<string, string>>;
      readonly continue?: boolean;
      /** Conditions on the request, such as a cookie it must carry. */
      readonly has?: readonly { readonly type: "cookie"; readonly key: string }[];
    };

/**
 * The parts of config.json that Whippet writes.
 *
 * @example
 * ```ts
 * const config: VercelOutputConfig = { version: 3, routes: [], overrides: {}, crons: [], framework: { slug: "whippet" } };
 * ```
 */
export interface VercelOutputConfig {
  readonly version: 3;
  readonly routes: readonly VercelRoute[];
  readonly overrides: Readonly<Record<string, { readonly path: string; readonly contentType: string }>>;
  readonly crons: readonly VercelCron[];
  readonly framework: { readonly slug: string; readonly version?: string };
}

/**
 * What {@link vercelConfig} needs.
 *
 * @example
 * ```ts
 * const input: VercelConfigInput = { routeRules: undefined, locales: [], securityHeaders: {}, pages: [], crons: [] };
 * ```
 */
export interface VercelConfigInput {
  /** The `routeRules` option, unchecked. */
  readonly routeRules: unknown;
  /** Locale codes of `i18n`: a rule also covers its path under each prefix (decision 0410). */
  readonly locales: readonly string[];
  /** Headers every static file gets, as the built server adds them to `public/` files. */
  readonly securityHeaders: Readonly<Record<string, string>>;
  /** Prerendered pages: `index.html` files under `static/`, by path with `/`. */
  readonly pages: readonly string[];
  readonly crons: readonly VercelCron[];
  /** The `whippet-lang` version, shown by Vercel next to the deployment. */
  readonly version?: string;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A route rule pattern (decision 0410) as the regular expression of a Vercel route: `*` and `:name` match one
 * segment, a final `**` the rest of the path or nothing, a trailing slash is ignored, and with `locales` the path may
 * start with a locale prefix.
 *
 * @example
 * ```ts
 * patternSource(compilePattern("/blog/**"), []); // "^/blog(?:/.*)?/?$"
 * patternSource(compilePattern("/docs/:page"), ["de"]); // "^(?:/(?:de))?/docs/[^/]+/?$"
 * ```
 */
export function patternSource(pattern: Pattern, locales: readonly string[]): string {
  const prefix = locales.length === 0 ? "" : `(?:/(?:${locales.map(escapeRegExp).join("|")}))?`;
  const segments = pattern.segments.map((segment) => (segment === "*" ? "/[^/]+" : `/${escapeRegExp(segment)}`));
  return `^${prefix}${segments.join("")}${pattern.rest ? "(?:/.*)?" : ""}/?$`;
}

/**
 * The `headers` of route rules as `hit` routes, from the least to the most specific pattern, so the most specific
 * rule wins a header both set, as in the app. Rules are checked with the app's own compiler first, so a bad rule
 * fails the build with the message startup would give.
 *
 * @example
 * ```ts
 * ruleHeaderRoutes({ "/docs/**": { headers: { "x-robots-tag": "noindex" } } }, []);
 * // [{ src: "^/docs(?:/.*)?/?$", headers: { "x-robots-tag": "noindex" }, continue: true }]
 * ```
 */
export function ruleHeaderRoutes(routeRules: unknown, locales: readonly string[]): VercelRoute[] {
  compileRouteRules(routeRules);
  if (typeof routeRules !== "object" || routeRules === null) return [];
  const withHeaders: { pattern: Pattern; headers: Record<string, string> }[] = [];
  for (const [source, rule] of Object.entries(routeRules)) {
    const headers: unknown = typeof rule === "object" && rule !== null ? Reflect.get(rule, "headers") : undefined;
    if (typeof headers !== "object" || headers === null || Object.keys(headers).length === 0) continue;
    // compileRouteRules checked every value to be a string.
    const lower = Object.fromEntries(
      Object.entries(headers as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]),
    );
    withHeaders.push({ pattern: compilePattern(source), headers: lower });
  }
  return withHeaders
    .sort((a, b) => bySpecificity(a.pattern, b.pattern))
    .map(({ pattern, headers }) => ({ src: patternSource(pattern, locales), headers, continue: true }));
}

/**
 * The served path of a prerendered page: `about/index.html` is `/about`, without the `.html` or a trailing slash, as
 * the built server answers it.
 *
 * @example
 * ```ts
 * pageOverrides(["index.html", "docs/start/index.html"]);
 * // { "docs/start/index.html": { path: "docs/start", contentType: "text/html; charset=utf-8" } }
 * ```
 */
export function pageOverrides(pages: readonly string[]): VercelOutputConfig["overrides"] {
  const overrides: Record<string, { path: string; contentType: string }> = {};
  for (const page of pages) {
    // `/` is served from `index.html` without an override.
    if (page === "index.html" || !page.endsWith("/index.html")) continue;
    overrides[page] = { path: page.slice(0, -"/index.html".length), contentType: "text/html; charset=utf-8" };
  }
  return overrides;
}

/**
 * The whole config.json.
 *
 * @example
 * ```ts
 * vercelConfig({ routeRules: undefined, locales: [], securityHeaders: {}, pages: ["index.html"], crons: [] }).routes;
 * // [{ handle: "filesystem" }, { src: "^/(.*)$", dest: "/__whippet" }, { handle: "hit" }, ...]
 * ```
 */
export function vercelConfig(input: VercelConfigInput): VercelOutputConfig {
  const hit: VercelRoute[] = [
    ...(Object.keys(input.securityHeaders).length === 0
      ? []
      : [{ src: "^/(.*)$", headers: input.securityHeaders, continue: true }]),
    {
      src: `^/(?:${IMMUTABLE_DIRS.map(escapeRegExp).join("|")})/(.*)$`,
      headers: { "cache-control": "public, max-age=31536000, immutable" },
      continue: true,
    },
    ...ruleHeaderRoutes(input.routeRules, input.locales),
  ];
  return {
    version: 3,
    routes: [
      // After a refused form post, the page renders in the function to show the messages, instead of its
      // prerendered file, which shows none (decision 0913). The cookie is limited to the form's path.
      { src: "^/(.*)$", has: [{ type: "cookie", key: FORM_COOKIES.production }], dest: `/${FUNCTION_NAME}` },
      { handle: "filesystem" },
      { src: "^/(.*)$", dest: `/${FUNCTION_NAME}` },
      { handle: "hit" },
      ...hit,
    ],
    overrides: pageOverrides(input.pages),
    crons: input.crons,
    framework: input.version === undefined ? { slug: "whippet" } : { slug: "whippet", version: input.version },
  };
}

/**
 * Settings of the function, from the project's `vercel.json` (`bunVersion`, `regions`) where it has them.
 *
 * @example
 * ```ts
 * const settings: FunctionSettings = { bunVersion: "1.4.x", regions: ["fra1"] };
 * ```
 */
export interface FunctionSettings {
  readonly bunVersion: BunVersion;
  readonly regions?: readonly string[];
}

/**
 * The function's `.vc-config.json`: Bun runs `index.mjs` through Vercel's Node.js launcher (`runtime: bun1.x` or
 * `bun1.4.x`, as `@vercel/node` writes it for a project with `bunVersion`), with streamed responses.
 *
 * @example
 * ```ts
 * functionConfig({ bunVersion: "1.4.x" });
 * // { runtime: "bun1.4.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, ... }
 * ```
 */
export function functionConfig(settings: FunctionSettings): Record<string, unknown> {
  return {
    runtime: `bun${settings.bunVersion}`,
    handler: "index.mjs",
    launcherType: "Nodejs",
    shouldAddHelpers: false,
    supportsResponseStreaming: true,
    ...(settings.regions === undefined ? {} : { regions: settings.regions }),
  };
}

/**
 * Reads the function settings from the text of a `vercel.json`, or returns a message for a value Vercel would not
 * take. Unknown keys are Vercel's business and left alone.
 *
 * @example
 * ```ts
 * functionSettings('{ "bunVersion": "1.x", "regions": ["fra1"] }'); // { bunVersion: "1.x", regions: ["fra1"] }
 * functionSettings(null); // { bunVersion: "1.4.x" }
 * ```
 */
export function functionSettings(text: string | null): FunctionSettings | string {
  if (text === null) return { bunVersion: "1.4.x" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return "vercel.json is not valid JSON.";
  }
  if (typeof json !== "object" || json === null) return "vercel.json must hold an object.";
  const version: unknown = Reflect.get(json, "bunVersion") ?? "1.4.x";
  if (!BUN_VERSIONS.some((known) => known === version)) {
    return `vercel.json: bunVersion must be ${BUN_VERSIONS.map((known) => `"${known}"`).join(" or ")}, the versions Vercel runs.`;
  }
  const regions: unknown = Reflect.get(json, "regions");
  if (regions !== undefined && (!Array.isArray(regions) || !regions.every((region) => typeof region === "string"))) {
    return 'vercel.json: regions must be a list of region ids, such as ["fra1"].';
  }
  // Checked against BUN_VERSIONS just above.
  const bunVersion = version as BunVersion;
  return regions === undefined ? { bunVersion } : { bunVersion, regions };
}
