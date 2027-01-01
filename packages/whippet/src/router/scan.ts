/**
 * File routes (decision 0111): turns a `pages/` directory into a route table. Synchronous and free of Elysia, so
 * the plugin can mount routes while `whippet()` runs and tests can check the table on its own.
 *
 * - `index.whip` is its directory (`/`, `/users`), any other file adds a segment (`about.whip` is `/about`);
 * - `[id]` is a parameter (`/users/:id`), `[...rest].whip` matches the rest of the path;
 * - `_layout.whip` wraps every page below it through `@children`; `404.whip` is the not-found page below it and
 *   `error.whip` the server-error page (decision 0213);
 * - `_middleware.ts` runs before every page below it (decision 0212);
 * - `.md` files are pages too, with the same names (`about.md` is `/about`, decision 0161);
 * - other files starting with `_`, and files that are not `.whip` or `.md`, are not routes.
 */
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { i18nOf } from "../i18n/config";
import { routeTree, sourcesOf, type RouteSource, type RouteTree } from "./sources";

/** One page: its Elysia path and the files that render it. */
export interface PageEntry {
  /** Elysia path, for example `/users/:id` or `/docs/*`. */
  readonly path: string;
  /** Absolute path of the page. */
  readonly file: string;
  /** Absolute paths of the layouts around it, outermost first. */
  readonly layouts: readonly string[];
  /** The name of a `[...name]` segment, whose value Elysia calls `*`; `null` without one. */
  readonly rest: string | null;
  /** Absolute paths of the `_middleware.ts` files above it, outermost first (decision 0212). */
  readonly middleware: readonly string[];
  /**
   * A Markdown page's file per language, with `i18n` (decision 0922): `about.md` (the default language) and
   * `about.fr.md` give `{ en: ".../about.md", fr: ".../about.fr.md" }`. The page exists only in these languages.
   * Absent for a page without language variants, which every language serves.
   */
  readonly variants?: Readonly<Record<string, string>>;
}

/** The languages of a site, for {@link scanPages} to find the language variants of Markdown pages. */
export interface PageLocales {
  readonly locales: readonly string[];
  readonly defaultLocale: string;
}

/** The route table of a pages directory. */
export interface PageTable {
  /** Absolute path of the pages directory. */
  readonly dir: string;
  /** Pages in matching order: static segments before parameters before catch-alls. */
  readonly pages: readonly PageEntry[];
  /** `404.whip` pages by directory, as URL-like keys: `""` for the root, `"users"` for `pages/users/404.whip`. */
  readonly notFound: ReadonlyMap<string, PageEntry>;
  /** `error.whip` pages by directory, keyed like {@link PageTable.notFound} (decision 0213). */
  readonly errors: ReadonlyMap<string, PageEntry>;
  /** The root `503.whip`: the page shown while the app is down for maintenance (decision 0586). */
  readonly maintenance?: PageEntry;
}

/** One segment of a file route: a static name, `[name]` or `[...name]`. Shared with server routes (decision 0210). */
export type Segment =
  | { readonly kind: "static"; readonly text: string }
  | { readonly kind: "param"; readonly name: string }
  | { readonly kind: "rest"; readonly name: string };

const STATIC = /^[\w.~-]+$/;
const NAME = /^[A-Za-z_$][\w$]*$/;
const RANK = { static: 0, param: 1, rest: 2 } as const;
/** The per-directory middleware file of decision 0212. */
export const MIDDLEWARE_FILE = "_middleware.ts";

function fail(file: string, message: string, option = "pages"): never {
  throw new Error(`whippet: ${option}: ${file}: ${message}`);
}

/**
 * Reads one file or directory name as a segment; `option` names the plugin option in the startup error.
 *
 * @example
 * ```ts
 * segmentOf("[id]", "users/[id].whip"); // { kind: "param", name: "id" }
 * ```
 */
export function segmentOf(name: string, where: string, option = "pages"): Segment {
  const param = /^\[(\.\.\.)?([^\]]*)\]$/.exec(name);
  if (param === null) {
    if (!STATIC.test(name)) {
      fail(
        where,
        `"${name}" can only contain letters, digits, "-", "_", "." and "~", or be [name] or [...name].`,
        option,
      );
    }
    return { kind: "static", text: name };
  }
  const id = param[2] ?? "";
  if (!NAME.test(id)) fail(where, `"${name}" needs a parameter name such as [id].`, option);
  return param[1] === undefined ? { kind: "param", name: id } : { kind: "rest", name: id };
}

/**
 * The Elysia path of a list of segments.
 *
 * @example
 * ```ts
 * pathOf([{ kind: "static", text: "users" }, { kind: "param", name: "id" }]); // "/users/:id"
 * ```
 */
export function pathOf(segments: readonly Segment[]): string {
  const parts = segments.map((segment) =>
    segment.kind === "static" ? segment.text : segment.kind === "param" ? `:${segment.name}` : "*",
  );
  return `/${parts.join("/")}`;
}

/**
 * Same shape regardless of parameter names: `/users/:id` and `/users/:slug` are the same route.
 *
 * @example
 * ```ts
 * shapeOf([{ kind: "param", name: "id" }]) === shapeOf([{ kind: "param", name: "slug" }]); // true
 * ```
 */
export function shapeOf(segments: readonly Segment[]): string {
  return segments.map((segment) => (segment.kind === "static" ? `s:${segment.text}` : segment.kind)).join("/");
}

/**
 * Route order: static segments before parameters before catch-alls, segment by segment, then by name.
 *
 * @example
 * ```ts
 * routes.sort((a, b) => compareSegments(a.segments, b.segments));
 * ```
 */
export function compareSegments(a: readonly Segment[], b: readonly Segment[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    // Both exist inside the shorter length; the check satisfies noUncheckedIndexedAccess.
    if (x === undefined || y === undefined) break;
    if (x.kind !== y.kind) return RANK[x.kind] - RANK[y.kind];
    const left = x.kind === "static" ? x.text : "";
    const right = y.kind === "static" ? y.text : "";
    if (left !== right) return left < right ? -1 : 1;
  }
  return a.length - b.length;
}

interface Found {
  readonly segments: Segment[];
  readonly file: string;
  readonly layouts: string[];
  readonly middleware: string[];
  readonly where: string;
  /** The language of a Markdown variant such as `about.fr.md` (decision 0922). */
  readonly locale?: string;
  readonly variants?: Readonly<Record<string, string>>;
}

/** The language suffix of a Markdown page's name, `about.fr` giving `["about", "fr"]`, when it is a site locale. */
function variantOf(name: string, locales: PageLocales | null): readonly [string, string] | null {
  if (locales === null) return null;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const locale = name.slice(dot + 1);
  return locales.locales.includes(locale) ? [name.slice(0, dot), locale] : null;
}

/**
 * Merges the language variants of each Markdown page into one page (decision 0922): the file without a suffix is
 * the default language's, like one with the default language's suffix; naming the same language twice is an error.
 */
function mergeVariants(pages: readonly Found[], locales: PageLocales | null): Found[] {
  if (locales === null) return [...pages];
  const groups = new Map<string, Found[]>();
  for (const page of pages) {
    if (!page.file.endsWith(".md")) continue;
    const key = shapeOf(page.segments);
    groups.set(key, [...(groups.get(key) ?? []), page]);
  }
  const merged: Found[] = [];
  const done = new Set<string>();
  for (const page of pages) {
    const key = shapeOf(page.segments);
    const group = page.file.endsWith(".md") ? (groups.get(key) ?? []) : [];
    if (!group.some((found) => found.locale !== undefined)) {
      merged.push(page);
      continue;
    }
    if (done.has(key)) continue;
    done.add(key);
    const variants: Record<string, string> = {};
    for (const found of group) {
      const locale = found.locale ?? locales.defaultLocale;
      const other = variants[locale];
      if (other !== undefined) fail(found.where, `it is the "${locale}" text of the same page as ${other}.`);
      variants[locale] = found.file;
    }
    const first = group[0] ?? page;
    merged.push({ ...first, file: variants[locales.defaultLocale] ?? first.file, variants });
  }
  return merged;
}

function walk(
  tree: RouteTree,
  prefix: readonly Segment[],
  layouts: readonly string[],
  middleware: readonly string[],
  relative: string,
  out: { pages: Found[]; notFound: Map<string, PageEntry>; errors: Map<string, PageEntry>; maintenance?: PageEntry },
  locales: PageLocales | null = null,
): void {
  // The tree merges every source folder (decision 0433), so a layer's layout applies unless the project has one.
  const layout = tree.files.get("_layout.whip");
  const here = layout === undefined ? [...layouts] : [...layouts, layout];
  const guard = tree.files.get(MIDDLEWARE_FILE);
  const guards = guard === undefined ? [...middleware] : [...middleware, guard];
  for (const [name, child] of [...tree.dirs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const where = relative === "" ? name : `${relative}/${name}`;
    const segment = segmentOf(name, where);
    if (segment.kind === "rest") fail(where, "a [...name] catch-all must be a file, not a directory.");
    walk(child, [...prefix, segment], here, guards, where, out, locales);
  }
  for (const [fileName, file] of [...tree.files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const where = relative === "" ? fileName : `${relative}/${fileName}`;
    // `.md` pages follow the same naming rules as `.whip` pages (decision 0161); layouts stay `.whip`.
    const extension = /\.(?:whip|md)$/.exec(fileName)?.[0];
    if (extension === undefined || fileName.startsWith("_")) continue;
    const name = fileName.slice(0, -extension.length);
    if (name === "503" && prefix.length === 0) {
      // Shown instead of every route while the app is down (decision 0586), so it is not a route itself.
      out.maintenance = { path: "/", file, layouts: here, rest: null, middleware: [] };
      continue;
    }
    if (name === "404" || name === "error") {
      const key = prefix.map((segment) => (segment.kind === "static" ? segment.text : `[${segment.name}]`)).join("/");
      // Middleware guards routes; a 404 or error page answers a request that already failed (decision 0212).
      const special: PageEntry = { path: pathOf(prefix), file, layouts: here, rest: null, middleware: [] };
      (name === "404" ? out.notFound : out.errors).set(key, special);
      continue;
    }
    // `about.fr.md` is the French text of `about.md` (decision 0922).
    const variant = extension === ".md" ? variantOf(name, locales) : null;
    const base = variant?.[0] ?? name;
    const segments = base === "index" ? [...prefix] : [...prefix, segmentOf(base, where)];
    const found = { segments, file, layouts: here, middleware: guards, where };
    out.pages.push(variant === null ? found : { ...found, locale: variant[1] });
  }
}

/**
 * Scans a pages directory, or several merged by path with later ones winning (decision 0433), into a route table. Throws at startup for a directory not named `pages` (only files
 * under `pages/` may use `@route`), an invalid file name, or two files for the same route.
 *
 * @example
 * ```ts
 * const table = scanPages("/repo/app/pages");
 * table.pages.map((page) => page.path); // ["/", "/about", "/users/:id", "/*"]
 * ```
 */
export function scanPages(dir: string | readonly RouteSource[], locales: PageLocales | null = null): PageTable {
  const sources = typeof dir === "string" ? [dir] : dir;
  for (const source of sources) {
    if (typeof source === "string" && basename(resolve(source)) !== "pages") {
      fail(
        resolve(source),
        'the pages directory must be named "pages", because only files under pages/ may use @route.',
      );
    }
  }
  const folders = sources.filter((source) => typeof source === "string");
  // The last folder is the project's own; a list of single files alone has no folder.
  const root = resolve(folders.at(-1) ?? ".");
  const out: Parameters<typeof walk>[5] = { pages: [], notFound: new Map(), errors: new Map() };
  walk(routeTree(sources, { folderName: "pages", prefix: "", option: "pages" }), [], [], [], "", out, locales);
  out.pages = mergeVariants(out.pages, locales);
  const seen = new Map<string, string>();
  for (const page of out.pages) {
    const shape = shapeOf(page.segments);
    const other = seen.get(shape);
    if (other !== undefined) fail(page.where, `it is the same route as ${other} (${pathOf(page.segments)}).`);
    seen.set(shape, page.where);
  }
  const pages = out.pages
    .sort((a, b) => compareSegments(a.segments, b.segments))
    .map((page): PageEntry => {
      const last = page.segments.at(-1);
      const entry: PageEntry = {
        path: pathOf(page.segments),
        file: page.file,
        layouts: page.layouts,
        rest: last?.kind === "rest" ? last.name : null,
        middleware: page.middleware,
      };
      return page.variants === undefined ? entry : { ...entry, variants: page.variants };
    });
  const table = { dir: root, pages, notFound: out.notFound, errors: out.errors };
  return out.maintenance === undefined ? table : { ...table, maintenance: out.maintenance };
}

/**
 * The `404.whip` for a URL path: the one in the deepest directory whose static names match the path's leading
 * segments, or `null` when the pages directory has none.
 *
 * @example
 * ```ts
 * notFoundPage(table, "/users/42/edit"); // pages/users/404.whip if it exists, else pages/404.whip
 * ```
 */
export function notFoundPage(table: PageTable, pathname: string): PageEntry | null {
  return nearest(table.notFound, pathname);
}

/**
 * The `error.whip` for a URL path, found like {@link notFoundPage} (decision 0213), or `null` when there is none.
 *
 * @example
 * ```ts
 * errorPageFor(table, "/admin/users"); // pages/admin/error.whip if it exists, else pages/error.whip
 * ```
 */
export function errorPageFor(table: PageTable, pathname: string): PageEntry | null {
  return nearest(table.errors, pathname);
}

function nearest(pages: ReadonlyMap<string, PageEntry>, pathname: string): PageEntry | null {
  const segments = pathname.split("/").filter((part) => part !== "");
  for (let length = segments.length; length >= 0; length--) {
    const found = pages.get(segments.slice(0, length).join("/"));
    if (found !== undefined) return found;
  }
  return null;
}

/**
 * The page table of a config, read the way the plugin reads it: its `pages` option (one folder or a list), or
 * `app/pages` when that folder exists; `null` when the project has no pages. Build steps use it, so the pages of
 * layers and modules get stylesheets, client bundles and prerendering like the project's own (decision 0433).
 *
 * @example
 * ```ts
 * scanConfiguredPages(config, "/repo/site")?.pages.map((page) => page.path);
 * ```
 */
export function scanConfiguredPages(config: unknown, root: string): PageTable | null {
  const option: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "pages") : undefined;
  if (typeof option === "string") {
    // A configured folder that does not exist yet means no pages, as the default folder does.
    const dir = resolve(root, option);
    return existsSync(dir) ? scanPages(dir, i18nOf(config)) : null;
  }
  if (Array.isArray(option)) {
    // The config's own type check (defineConfig) gives a list its RouteSource shape.
    return scanPages(sourcesOf(root, option as readonly RouteSource[]), i18nOf(config));
  }
  const fallback = join(root, "app", "pages");
  return existsSync(fallback) ? scanPages(fallback, i18nOf(config)) : null;
}
