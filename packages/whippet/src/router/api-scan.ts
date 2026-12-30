/**
 * Server routes (decision 0210): turns an `api/` directory into a route table with the naming and ordering rules of
 * pages (decision 0111). `api/users/[id].ts` is `/api/users/:id`: the URL is the file's path under `app/`.
 * Synchronous and free of Elysia, like the pages scan.
 */
import { existsSync, readdirSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { isModuleName } from "./middleware";
import { compareSegments, MIDDLEWARE_FILE, pathOf, segmentOf, shapeOf, type Segment } from "./scan";

/** One server route: its Elysia path and the module that handles it. */
export interface ApiEntry {
  /** Elysia path, for example `/api/users/:id`. */
  readonly path: string;
  /** Absolute path of the module. */
  readonly file: string;
  /** The name of a `[...name]` segment, whose value Elysia calls `*`; `null` without one. */
  readonly rest: string | null;
  /** Absolute paths of the `_middleware.ts` files above it, outermost first (decision 0212). */
  readonly middleware: readonly string[];
}

/** The route table of an `api` directory. */
export interface ApiTable {
  /** Absolute path of the directory. */
  readonly dir: string;
  /** Routes in matching order: static segments before parameters before catch-alls. */
  readonly routes: readonly ApiEntry[];
}

/** Where server routes are mounted: the name of their directory (decision 0210). */
export const API_PREFIX = "/api";

const PREFIX: readonly Segment[] = [{ kind: "static", text: "api" }];

function fail(file: string, message: string): never {
  throw new Error(`whippet({ api }): ${file}: ${message}`);
}

interface Found {
  readonly segments: Segment[];
  readonly file: string;
  readonly middleware: readonly string[];
  readonly where: string;
}

function walk(
  dir: string,
  prefix: readonly Segment[],
  middleware: readonly string[],
  relative: string,
  out: Found[],
): void {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  const guard = entries.find((entry) => entry.isFile() && entry.name === MIDDLEWARE_FILE);
  const here = guard === undefined ? middleware : [...middleware, join(dir, guard.name)];
  for (const entry of entries) {
    const where = relative === "" ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) {
      const segment = segmentOf(entry.name, where, "api");
      if (segment.kind === "rest") fail(where, "a [...name] catch-all must be a file, not a directory.");
      walk(join(dir, entry.name), [...prefix, segment], here, where, out);
      continue;
    }
    if (!entry.isFile() || !isModuleName(entry.name)) continue;
    const name = entry.name.slice(0, -".ts".length);
    const segments = name === "index" ? [...prefix] : [...prefix, segmentOf(name, where, "api")];
    out.push({ segments, file: join(dir, entry.name), middleware: here, where });
  }
}

/**
 * Scans an `api` directory into a route table. Throws at startup for a directory not named `api` (the URL repeats
 * the directory's name), an invalid file name, or two files for the same route.
 *
 * @example
 * ```ts
 * scanApi("/repo/app/api").routes.map((route) => route.path); // ["/api/health", "/api/users/:id"]
 * ```
 */
export function scanApi(dir: string): ApiTable {
  const root = resolve(dir);
  if (basename(root) !== "api") {
    fail(root, 'the server routes directory must be named "api", because its routes are served under /api.');
  }
  const found: Found[] = [];
  walk(root, PREFIX, [], "", found);
  const seen = new Map<string, string>();
  for (const route of found) {
    const shape = shapeOf(route.segments);
    const other = seen.get(shape);
    if (other !== undefined) fail(route.where, `it is the same route as ${other} (${pathOf(route.segments)}).`);
    seen.set(shape, route.where);
  }
  const routes = found
    .sort((a, b) => compareSegments(a.segments, b.segments))
    .map((route): ApiEntry => {
      const last = route.segments.at(-1);
      return {
        path: pathOf(route.segments),
        file: route.file,
        rest: last?.kind === "rest" ? last.name : null,
        middleware: route.middleware,
      };
    });
  return { dir: root, routes };
}

/**
 * Whether a URL path belongs to the server routes: `/api` or anything below it.
 *
 * @example
 * ```ts
 * isApiPath("/api/users/1"); // true
 * isApiPath("/apis"); // false
 * ```
 */
export function isApiPath(pathname: string): boolean {
  return pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`);
}

/**
 * The TypeScript modules of the file routes of a project, by project-relative path with `/` separators: every
 * server route and `_middleware.ts` under `app/api`, every `_middleware.ts` under `app/pages`, and the global
 * middleware in `app/middleware`. `whippet build` bundles them like templates (decision 0216).
 *
 * @example
 * ```ts
 * routeModuleFiles("/repo/site"); // ["app/api/health.ts", "app/middleware/headers.ts", "app/pages/admin/_middleware.ts"]
 * ```
 */
export function routeModuleFiles(root: string): string[] {
  const found: string[] = [];
  const walkDir = (dir: string, keep: (name: string) => boolean, deep: boolean): void => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory() && deep && !entry.name.startsWith(".")) walkDir(path, keep, deep);
      else if (entry.isFile() && keep(entry.name)) found.push(relative(root, path).split(sep).join("/"));
    }
  };
  walkDir(join(root, "app", "api"), (name) => isModuleName(name) || name === MIDDLEWARE_FILE, true);
  walkDir(join(root, "app", "middleware"), isModuleName, false);
  walkDir(join(root, "app", "pages"), (name) => name === MIDDLEWARE_FILE, true);
  return found;
}
