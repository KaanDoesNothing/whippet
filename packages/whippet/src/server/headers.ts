/**
 * Security headers the Elysia plugin adds to every response (decision 0202).
 *
 * Each header is on by default and can be turned off on its own with `false`. A response that already carries a
 * header keeps its own value, because Elysia only adds `set.headers` that the response does not have. The
 * Content Security Policy is the exception to "on by default": the browser runtime evaluates expressions at
 * runtime until the signals runtime replaces it, so no useful policy works for every app yet.
 */

/**
 * A `Referrer-Policy` value.
 *
 * @example
 * ```ts
 * const policy: ReferrerPolicyValue = "no-referrer";
 * ```
 */
export type ReferrerPolicyValue =
  | "no-referrer"
  | "no-referrer-when-downgrade"
  | "origin"
  | "origin-when-cross-origin"
  | "same-origin"
  | "strict-origin"
  | "strict-origin-when-cross-origin"
  | "unsafe-url";

/**
 * A Content Security Policy directive name. Fetch directives, document and navigation directives, and reporting.
 *
 * @example
 * ```ts
 * const name: CspDirective = "script-src";
 * ```
 */
export type CspDirective =
  | "default-src"
  | "script-src"
  | "script-src-elem"
  | "script-src-attr"
  | "style-src"
  | "style-src-elem"
  | "style-src-attr"
  | "img-src"
  | "font-src"
  | "connect-src"
  | "media-src"
  | "object-src"
  | "frame-src"
  | "child-src"
  | "worker-src"
  | "manifest-src"
  | "base-uri"
  | "form-action"
  | "frame-ancestors"
  | "sandbox"
  | "upgrade-insecure-requests"
  | "report-uri"
  | "report-to";

/**
 * The plugin's `contentSecurityPolicy` option: directives and their sources, written as in the header
 * (keywords keep their quotes, as in `"'self'"`). A directive with an empty list, such as
 * `"upgrade-insecure-requests": []`, is written without a value.
 *
 * @example
 * ```ts
 * const csp: ContentSecurityPolicy = {
 *   directives: { "default-src": ["'self'"], "object-src": ["'none'"], "base-uri": ["'self'"] },
 *   reportOnly: true,
 * };
 * ```
 */
export interface ContentSecurityPolicy {
  readonly directives: Readonly<Partial<Record<CspDirective, readonly string[]>>>;
  /** Sends `Content-Security-Policy-Report-Only`, which reports violations without blocking. Defaults to false. */
  readonly reportOnly?: boolean;
}

/**
 * The plugin's `securityHeaders` option. Every header is on by default; `false` turns one off.
 *
 * @example
 * ```ts
 * const headers: SecurityHeadersOptions = { frameOptions: "DENY", crossOriginOpenerPolicy: false };
 * ```
 */
export interface SecurityHeadersOptions {
  /** `X-Content-Type-Options: nosniff`, so browsers never guess a script or a page from a file's bytes. Default on. */
  readonly contentTypeOptions?: boolean;
  /** `Referrer-Policy`. Defaults to `strict-origin-when-cross-origin`: other sites see the origin, never the path. */
  readonly referrerPolicy?: ReferrerPolicyValue | false;
  /**
   * `X-Frame-Options`, against clickjacking. Defaults to `SAMEORIGIN`. With a Content Security Policy that has no
   * `frame-ancestors`, the matching `frame-ancestors` (`'self'` or `'none'`) is added to it as well.
   */
  readonly frameOptions?: "DENY" | "SAMEORIGIN" | false;
  /** `Cross-Origin-Opener-Policy`. Defaults to `same-origin`; sign-in popups from another origin need `same-origin-allow-popups`. */
  readonly crossOriginOpenerPolicy?: "same-origin" | "same-origin-allow-popups" | "unsafe-none" | false;
  /**
   * A `Content-Security-Policy`. **Off by default**: the browser runtime needs `'unsafe-eval'` in `script-src`
   * until the signals runtime replaces it, and development pages inline their styles.
   */
  readonly contentSecurityPolicy?: ContentSecurityPolicy | false;
}

const DIRECTIVE_NAME = /^[a-z][a-z-]*$/;
// A `;` would start another directive and a `,` another policy; whitespace separates sources; controls would
// break the header.
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected.
const BAD_SOURCE = /[;,\s\u0000-\u001f\u007f]/;

function policyText(csp: ContentSecurityPolicy, frameOptions: SecurityHeadersOptions["frameOptions"]): string {
  // Object.entries widens to string keys; the names are checked below because plain JavaScript can pass anything.
  const entries = Object.entries(csp.directives) as [string, readonly string[] | undefined][];
  const parts: string[] = [];
  for (const [name, sources] of entries) {
    if (sources === undefined) continue;
    if (!DIRECTIVE_NAME.test(name)) {
      throw new Error(`whippet: securityHeaders.contentSecurityPolicy: ${JSON.stringify(name)} is not a directive.`);
    }
    for (const source of sources) {
      if (source === "" || BAD_SOURCE.test(source)) {
        throw new Error(
          `whippet: securityHeaders.contentSecurityPolicy: ${JSON.stringify(source)} in "${name}" is not ` +
            `a source; give one source per array item, such as "'self'" or "https://cdn.example.com".`,
        );
      }
    }
    parts.push(sources.length === 0 ? name : `${name} ${sources.join(" ")}`);
  }
  if (frameOptions !== false && csp.directives["frame-ancestors"] === undefined) {
    parts.push(`frame-ancestors ${frameOptions === "DENY" ? "'none'" : "'self'"}`);
  }
  return parts.join("; ");
}

/**
 * The policy with the config's `fetch.origins` allowed in `connect-src` (decision 0507), so `fetch` lines can reach
 * them under the policy. `connect-src` starts from `default-src` when the policy has no `connect-src` of its own;
 * a policy with neither restricts no connections, and is left as it is.
 *
 * @example
 * ```ts
 * withConnectSources({ directives: { "default-src": ["'self'"] } }, ["https://api.example.com"]);
 * // { directives: { "default-src": ["'self'"], "connect-src": ["'self'", "https://api.example.com"] } }
 * ```
 */
export function withConnectSources(csp: ContentSecurityPolicy, origins: readonly string[]): ContentSecurityPolicy {
  const base = csp.directives["connect-src"] ?? csp.directives["default-src"];
  if (origins.length === 0 || base === undefined || base.includes("*")) return csp;
  const kept = base.filter((source) => source !== "'none'");
  const sources = [...kept, ...origins.filter((origin) => !kept.includes(origin))];
  return { ...csp, directives: { ...csp.directives, "connect-src": sources } };
}

/**
 * Resolves the `securityHeaders` option once at startup into the headers to add to every response. Throws for a
 * policy that could not be written as one header, so a typo stops the server.
 *
 * @example
 * ```ts
 * securityHeaders({});
 * // {
 * //   "x-content-type-options": "nosniff",
 * //   "referrer-policy": "strict-origin-when-cross-origin",
 * //   "x-frame-options": "SAMEORIGIN",
 * //   "cross-origin-opener-policy": "same-origin",
 * // }
 * securityHeaders(false); // {}
 * ```
 */
export function securityHeaders(
  options: SecurityHeadersOptions | false = {},
  fetchOrigins: readonly string[] = [],
): Readonly<Record<string, string>> {
  if (options === false) return {};
  const headers: Record<string, string> = {};
  if (options.contentTypeOptions !== false) headers["x-content-type-options"] = "nosniff";
  const referrer = options.referrerPolicy ?? "strict-origin-when-cross-origin";
  if (referrer !== false) headers["referrer-policy"] = referrer;
  const frameOptions = options.frameOptions ?? "SAMEORIGIN";
  if (frameOptions !== false) headers["x-frame-options"] = frameOptions;
  const opener = options.crossOriginOpenerPolicy ?? "same-origin";
  if (opener !== false) headers["cross-origin-opener-policy"] = opener;
  const csp = options.contentSecurityPolicy ?? false;
  if (csp !== false) {
    const name = csp.reportOnly === true ? "content-security-policy-report-only" : "content-security-policy";
    headers[name] = policyText(withConnectSources(csp, fetchOrigins), frameOptions);
  }
  return headers;
}
