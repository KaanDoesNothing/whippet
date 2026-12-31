/**
 * Route rule patterns (decision 0410): `/old` matches one path, `*` (or `:name`) one segment, and a final `**`
 * the rest of the path, including nothing (`/blog/**` matches `/blog` too). When several patterns match, the
 * most specific one wins each setting it names; the others still contribute what it leaves out.
 */

/**
 * A compiled pattern.
 *
 * @example
 * ```ts
 * const pattern: Pattern = compilePattern("/blog/**");
 * ```
 */
export interface Pattern {
  readonly source: string;
  readonly segments: readonly string[];
  /** Ends in `**`. */
  readonly rest: boolean;
}

/**
 * Compiles a route rule pattern, or throws a message for one that is not a path.
 *
 * @example
 * ```ts
 * compilePattern("/api/**"); // { source: "/api/**", segments: ["api"], rest: true }
 * ```
 */
export function compilePattern(source: string): Pattern {
  if (!source.startsWith("/")) {
    throw new TypeError(`whippet: routeRules: ${JSON.stringify(source)} must start with "/". Write "/${source}".`);
  }
  const parts = source.split("/").filter((part) => part !== "");
  const rest = parts.at(-1) === "**";
  const segments = rest ? parts.slice(0, -1) : parts;
  if (segments.some((part) => part.includes("**"))) {
    throw new TypeError(`whippet: routeRules: ${JSON.stringify(source)} may use "**" only as its last segment.`);
  }
  return { source, segments: segments.map((part) => (part.startsWith(":") ? "*" : part)), rest };
}

/**
 * Whether `path` (without query string) matches `pattern`. A trailing slash is ignored.
 *
 * @example
 * ```ts
 * matchesPattern(compilePattern("/blog/*"), "/blog/hello"); // true
 * ```
 */
export function matchesPattern(pattern: Pattern, path: string): boolean {
  const parts = path.split("/").filter((part) => part !== "");
  if (pattern.rest ? parts.length < pattern.segments.length : parts.length !== pattern.segments.length) return false;
  return pattern.segments.every((segment, i) => segment === "*" || segment === parts[i]);
}

/**
 * Orders patterns from least to most specific: more literal segments first, then no `**` over `**`, then fewer
 * `*`. Merging in this order lets the most specific pattern win.
 *
 * @example
 * ```ts
 * [compilePattern("/blog"), compilePattern("/**")].sort(bySpecificity); // "/**" first
 * ```
 */
export function bySpecificity(a: Pattern, b: Pattern): number {
  const literal = (pattern: Pattern): number => pattern.segments.filter((segment) => segment !== "*").length;
  const stars = (pattern: Pattern): number => pattern.segments.length - literal(pattern);
  return (
    literal(a) - literal(b) ||
    Number(b.rest) - Number(a.rest) ||
    stars(b) - stars(a) ||
    a.source.localeCompare(b.source)
  );
}

/**
 * The part of `path` that a final `**` matched, with its leading `/`, or `""`.
 *
 * @example
 * ```ts
 * restOf(compilePattern("/old/**"), "/old/a/b"); // "/a/b"
 * ```
 */
export function restOf(pattern: Pattern, path: string): string {
  const parts = path.split("/").filter((part) => part !== "");
  const rest = parts.slice(pattern.segments.length);
  return rest.length === 0 ? "" : `/${rest.join("/")}`;
}
