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
import { readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";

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
  throw new Error(`whippet({ ${option} }): ${file}: ${message}`);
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
}

function walk(
  dir: string,
  prefix: readonly Segment[],
  layouts: readonly string[],
  middleware: readonly string[],
  relative: string,
  out: { pages: Found[]; notFound: Map<string, PageEntry>; errors: Map<string, PageEntry> },
): void {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  const layout = entries.find((entry) => entry.isFile() && entry.name === "_layout.whip");
  const here = layout === undefined ? [...layouts] : [...layouts, join(dir, layout.name)];
  const guard = entries.find((entry) => entry.isFile() && entry.name === MIDDLEWARE_FILE);
  const guards = guard === undefined ? [...middleware] : [...middleware, join(dir, guard.name)];
  for (const entry of entries) {
    const where = relative === "" ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      const segment = segmentOf(entry.name, where);
      if (segment.kind === "rest") fail(where, "a [...name] catch-all must be a file, not a directory.");
      walk(join(dir, entry.name), [...prefix, segment], here, guards, where, out);
      continue;
    }
    // `.md` pages follow the same naming rules as `.whip` pages (decision 0161); layouts stay `.whip`.
    const extension = /\.(?:whip|md)$/.exec(entry.name)?.[0];
    if (!entry.isFile() || extension === undefined || entry.name.startsWith("_")) continue;
    const name = entry.name.slice(0, -extension.length);
    const file = join(dir, entry.name);
    if (name === "404" || name === "error") {
      const key = prefix.map((segment) => (segment.kind === "static" ? segment.text : `[${segment.name}]`)).join("/");
      // Middleware guards routes; a 404 or error page answers a request that already failed (decision 0212).
      const special: PageEntry = { path: pathOf(prefix), file, layouts: here, rest: null, middleware: [] };
      (name === "404" ? out.notFound : out.errors).set(key, special);
      continue;
    }
    const segments = name === "index" ? [...prefix] : [...prefix, segmentOf(name, where)];
    out.pages.push({ segments, file, layouts: here, middleware: guards, where });
  }
}

/**
 * Scans a pages directory into a route table. Throws at startup for a directory not named `pages` (only files
 * under `pages/` may use `@route`), an invalid file name, or two files for the same route.
 *
 * @example
 * ```ts
 * const table = scanPages("/repo/app/pages");
 * table.pages.map((page) => page.path); // ["/", "/about", "/users/:id", "/*"]
 * ```
 */
export function scanPages(dir: string): PageTable {
  const root = resolve(dir);
  if (basename(root) !== "pages") {
    fail(root, 'the pages directory must be named "pages", because only files under pages/ may use @route.');
  }
  const out = { pages: [] as Found[], notFound: new Map<string, PageEntry>(), errors: new Map<string, PageEntry>() };
  walk(root, [], [], [], "", out);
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
      return {
        path: pathOf(page.segments),
        file: page.file,
        layouts: page.layouts,
        rest: last?.kind === "rest" ? last.name : null,
        middleware: page.middleware,
      };
    });
  return { dir: root, pages, notFound: out.notFound, errors: out.errors };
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
