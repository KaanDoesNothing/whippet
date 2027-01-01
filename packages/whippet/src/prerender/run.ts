/**
 * The prerender pass of `whippet build` (decision 0165). It runs inside the built app, in a child process of the
 * build, so pages render exactly as `whippet start` would render them, and functions in the config (`routes`)
 * can call `content()`. Each page is requested like a browser without cookies would request it; a `200` HTML
 * answer is written to `public/<path>/index.html`.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { i18nOf } from "../i18n/config";
import { localizedRoutes, splitLocale } from "../i18n/routing";
import { MISSING_LOCALE_HEADER, pageExports } from "../router/page-info";
import { scanConfiguredPages } from "../router/scan";
import { prerenderRules } from "../rules/prerender";
import { settingsOf } from "../settings";
import type { PrerenderOptions } from "./options";
import { prerenderedPath } from "./serve";

/** Which pages a build prerenders: every page (`--prerender` or `prerender` in the config) or marked ones. */
export type PrerenderMode = "all" | "marked";

/**
 * What to prerender.
 *
 * @example
 * ```ts
 * const plan: PrerenderPlan = { paths: ["/", "/about"], crawl: true, exclude: [] };
 * ```
 */
export interface PrerenderPlan {
  /** Paths that must prerender; anything other than a `200` HTML answer is an error. */
  readonly paths: readonly string[];
  /** Follow links to other pages of the site; a broken link is a warning. */
  readonly crawl: boolean;
  /** Paths never prerendered; a final `*` matches the rest of the path. */
  readonly exclude: readonly string[];
}

/**
 * What a prerender pass did.
 *
 * @example
 * ```ts
 * const result: PrerenderResult = { written: ["/"], errors: [], warnings: [] };
 * ```
 */
export interface PrerenderResult {
  /** The pages written, as paths. */
  readonly written: readonly string[];
  /** Listed paths with a file extension, such as `/feed.xml`, written as that file (decision 0911). */
  readonly files?: readonly string[];
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  /** Paths of pages that do not exist in their language, such as a story only in English (decision 0922). */
  readonly skipped?: readonly string[];
}

const ORIGIN = "http://localhost";

/**
 * Whether `path` matches one of the `exclude` patterns.
 *
 * @example
 * ```ts
 * isExcluded("/admin/users", ["/admin/*"]); // true
 * ```
 */
export function isExcluded(path: string, exclude: readonly string[]): boolean {
  return exclude.some((pattern) => (pattern.endsWith("*") ? path.startsWith(pattern.slice(0, -1)) : path === pattern));
}

/**
 * A link's path when it points at another page of the same site: no other origin, no file extension. The
 * query and fragment are dropped, and so is a trailing slash.
 *
 * @example
 * ```ts
 * linkTarget("../guide#setup", "/docs/intro"); // "/guide"
 * linkTarget("https://example.com/", "/"); // null
 * ```
 */
export function linkTarget(href: string, from: string): string | null {
  let url: URL;
  try {
    url = new URL(href, `${ORIGIN}${from}`);
  } catch {
    return null;
  }
  if (url.origin !== ORIGIN) return null;
  const path = url.pathname.length > 1 && url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname;
  return isFilePath(path) ? null : path;
}

/** Whether the last segment of `path` has a file extension, as `/feed.xml` does and `/docs/intro` does not. */
function isFilePath(path: string): boolean {
  return /\.[A-Za-z0-9]+$/.test(path.slice(path.lastIndexOf("/") + 1));
}

/**
 * Writes the `200` answer of a listed path with a file extension, such as a feed or a JSON index from a server
 * route, as the file of that name (decision 0911). Returns a problem, or `null` when it was written.
 */
async function writeRouteFile(
  path: string,
  segments: readonly string[],
  response: Response,
  outDir: string,
): Promise<string | null> {
  if (response.status !== 200) return `${path}: answered ${String(response.status)}; not prerendered.`;
  const file = join(outDir, ...segments);
  if (existsSync(file)) return `${path}: ${file} already exists in public/; remove it or leave the path out.`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, new Uint8Array(await response.arrayBuffer()));
  return null;
}

/** The `href` of every `<a>` in `html`. */
async function linksOf(html: string): Promise<string[]> {
  const hrefs: string[] = [];
  const rewriter = new HTMLRewriter().on("a[href]", {
    element(element) {
      const href = element.getAttribute("href");
      if (href !== null) hrefs.push(href);
    },
  });
  await rewriter.transform(new Response(html)).text();
  return hrefs;
}

/**
 * Requests every planned path from `handle` (and, with `crawl`, every page they link to) and writes each HTML
 * page under `outDir`. A file that is already there (from `public/`) is never overwritten.
 *
 * @example
 * ```ts
 * const result = await prerender((request) => app.handle(request), plan, "/repo/site/dist/public");
 * ```
 */
export async function prerender(
  handle: (request: Request) => Promise<Response>,
  plan: PrerenderPlan,
  outDir: string,
): Promise<PrerenderResult> {
  const written: string[] = [];
  const files: string[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const skipped: string[] = [];
  const queue: { readonly path: string; readonly required: boolean; readonly from: string | null }[] = plan.paths.map(
    (path) => ({ path, required: true, from: null }),
  );
  const seen = new Set(queue.map((item) => item.path));
  for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
    const { path, required, from } = item;
    const problems = required ? errors : warnings;
    const segments = prerenderedPath(path);
    if (segments === null) {
      problems.push(`${path}: this path cannot be written as a file.`);
      continue;
    }
    // Prerendered pages are written whole, never streamed (decision 0741).
    const response = await handle(new Request(`${ORIGIN}${path}`, { headers: { "x-whippet-prerender": "1" } }));
    const type = response.headers.get("content-type") ?? "";
    // A listed file, such as `/feed.xml`, is written as it is, whatever its type (decision 0911). Crawled links to
    // files are never followed, so only `routes` reach this.
    if (required && isFilePath(path)) {
      // `segments` ends with the `index.html` a page would get; the file is the path itself.
      const problem = await writeRouteFile(path, segments.slice(0, -1), response, outDir);
      if (problem === null) files.push(path);
      else errors.push(problem);
      continue;
    }
    // A page that does not exist in this language (decision 0922): nothing to write, and nothing wrong.
    if (response.status === 404 && response.headers.get(MISSING_LOCALE_HEADER) === "1") {
      skipped.push(path);
      continue;
    }
    if (response.status !== 200 || !type.startsWith("text/html")) {
      const link = from === null ? "" : ` (linked from ${from})`;
      problems.push(
        `${path}${link}: answered ${String(response.status)} ${type}, not a 200 HTML page; not prerendered.`,
      );
      continue;
    }
    const html = await response.text();
    const file = join(outDir, ...segments);
    if (existsSync(file)) {
      errors.push(`${path}: ${file} already exists in public/; remove it or exclude the page.`);
      continue;
    }
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, html);
    written.push(path);
    if (!plan.crawl) continue;
    for (const href of await linksOf(html)) {
      const target = linkTarget(href, path);
      if (target === null || seen.has(target) || isExcluded(target, plan.exclude)) continue;
      seen.add(target);
      queue.push({ path: target, required: false, from: path });
    }
  }
  return { written, files, errors, warnings, skipped };
}

function optionsOf(value: boolean | PrerenderOptions | undefined): PrerenderOptions {
  return typeof value === "object" ? value : {};
}

/** A `.md` page's frontmatter `prerender`, or `undefined` for other pages. */
async function pageFlag(file: string): Promise<unknown> {
  if (!file.endsWith(".md")) return undefined;
  return pageExports(await import(pathToFileURL(file).href)).frontmatter.prerender;
}

/**
 * The plan for a project: in `all` mode every page without parameters (unless a `.md` page says
 * `prerender: false`), the config's `routes`, and crawled links; in `marked` mode only `.md` pages whose
 * frontmatter says `prerender: true`, without crawling.
 *
 * @example
 * ```ts
 * const plan = await planPrerender(config, "/repo/site/dist", "all");
 * ```
 */
export async function planPrerender(config: unknown, root: string, mode: PrerenderMode): Promise<PrerenderPlan> {
  const options = optionsOf(settingsOf(config).prerender);
  // Route rules may turn prerendering on or off by path (decision 0419).
  const rules = prerenderRules(config);
  const exclude = [...(options.exclude ?? []), ...rules.exclude];
  const paths: string[] = [];
  // Every pages folder of the config, layers and modules included (decision 0433).
  const table = scanConfiguredPages(config, root);
  if (table !== null) {
    for (const page of table.pages) {
      if (page.path.includes(":") || page.path.includes("*") || isExcluded(page.path, exclude)) continue;
      const flag = await pageFlag(page.file);
      // The page's own frontmatter wins, then the route rules, then the mode.
      const wanted = typeof flag === "boolean" ? flag : (rules.decide(page.path) ?? mode === "all");
      if (wanted) paths.push(page.path);
    }
  }
  for (const path of rules.paths) if (!paths.includes(path) && !isExcluded(path, exclude)) paths.push(path);
  if (mode === "all") {
    const routes = typeof options.routes === "function" ? await options.routes() : (options.routes ?? []);
    for (const route of routes) if (!paths.includes(route) && !isExcluded(route, exclude)) paths.push(route);
  }
  // With i18n, every path in every locale (decision 0296); under `prefix`, `/` itself is a redirect, not a page.
  const i18n = i18nOf(config);
  if (i18n === null) return { paths, crawl: mode === "all" && options.crawl !== false, exclude };
  // A pattern without a locale prefix applies in every locale, as in `site.sitemap.exclude` (decision 0926):
  // `/newsletter/*` leaves out `/fr/newsletter/*` too, while `/fr/*` leaves out only the French pages.
  const everywhere = [...exclude];
  for (const pattern of exclude) {
    if (splitLocale(pattern, i18n).prefixed) continue;
    for (const [, at] of localizedRoutes(pattern, i18n)) if (!everywhere.includes(at)) everywhere.push(at);
  }
  const localized: string[] = [];
  for (const path of paths) {
    for (const [, at] of localizedRoutes(splitLocale(path, i18n).path, i18n)) {
      if (!localized.includes(at) && !isExcluded(at, everywhere)) localized.push(at);
    }
  }
  return { paths: localized, crawl: mode === "all" && options.crawl !== false, exclude: everywhere };
}
