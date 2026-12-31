/**
 * Route rules in `whippet build` (decision 0419): `prerender: true` turns prerendering on for matching pages,
 * `prerender: false` keeps matching pages out, whatever the global `prerender` option says. A page's own
 * frontmatter `prerender` still wins over a rule.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG_FILES } from "../config";
import { compileRouteRules } from "./config";

/**
 * What the route rules say about prerendering.
 *
 * @example
 * ```ts
 * const rules: PrerenderRules = prerenderRules({ routeRules: { "/docs/**": { prerender: true } } });
 * ```
 */
export interface PrerenderRules {
  /** Whether any rule says `prerender: true`, so a build prerenders even without the `prerender` option. */
  readonly any: boolean;
  /** The rules' answer for one page path: `true`, `false`, or `undefined` when no rule says. */
  readonly decide: (path: string) => boolean | undefined;
  /** Paths named exactly by `prerender: true` patterns without wildcards, such as `"/blog/hello"`. */
  readonly paths: readonly string[];
  /** `prerender: false` patterns in the prerender `exclude` syntax, so crawling skips them too. */
  readonly exclude: readonly string[];
}

/**
 * Reads the prerender settings of `config.routeRules`.
 *
 * @example
 * ```ts
 * prerenderRules(config).decide("/docs/intro"); // true
 * ```
 */
export function prerenderRules(config: unknown): PrerenderRules {
  const option: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "routeRules") : undefined;
  const table = compileRouteRules(option);
  const exact = (segments: readonly string[]): string => `/${segments.join("/")}`;
  return {
    any: table.prerender.include.length > 0,
    decide: (path) => table.match(path).prerender,
    paths: table.prerender.include
      .filter((pattern) => !pattern.rest && !pattern.segments.includes("*"))
      .map((pattern) => exact(pattern.segments)),
    exclude: table.prerender.exclude
      .filter((pattern) => !pattern.segments.includes("*"))
      .flatMap((pattern) =>
        pattern.rest
          ? [exact(pattern.segments), `${exact(pattern.segments).replace(/\/$/, "")}/*`]
          : [exact(pattern.segments)],
      ),
  };
}

/**
 * Whether the project's config has a `prerender: true` route rule, read before the build runs.
 *
 * @example
 * ```ts
 * if (await configPrerenders("/srv/site")) mode ??= "marked";
 * ```
 */
export async function configPrerenders(root: string): Promise<boolean> {
  const name = CONFIG_FILES.find((file) => existsSync(join(root, file)));
  if (name === undefined) return false;
  const module: unknown = await import(pathToFileURL(resolve(root, name)).href);
  return prerenderRules(typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined).any;
}
