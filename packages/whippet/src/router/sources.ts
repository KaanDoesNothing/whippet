/**
 * Where file routes come from when a project has layers or modules (decisions 0431 and 0433): several folders,
 * merged by path, plus single files placed at a route. Later sources win: a project's `app/pages/about.whip`
 * replaces the same file of a base layer.
 */
import { readdirSync } from "node:fs";
import { basename, extname, isAbsolute, join, resolve } from "node:path";

/**
 * One file served at a route, as a module's `addPage()` or `addApiRoute()` gives it. `path` uses the file route
 * names: `"/admin/stats"`, `"/users/[id]"`, `"/api/beacon"`.
 *
 * @example
 * ```ts
 * const route: FileRoute = { path: "/admin/stats", file: "/repo/modules/stats/pages/stats.whip" };
 * ```
 */
export interface FileRoute {
  readonly path: string;
  readonly file: string;
}

/**
 * A folder of file routes, or one {@link FileRoute}. The `pages` and `api` options take one folder or a list of
 * these, lowest priority first.
 *
 * @example
 * ```ts
 * const pages: readonly RouteSource[] = ["../base/app/pages", "app/pages"];
 * ```
 */
export type RouteSource = string | FileRoute;

/** A folder as the route scanners see it: the winning file of each name, and the merged subfolders. */
export interface RouteTree {
  /** File name to absolute path. */
  readonly files: Map<string, string>;
  readonly dirs: Map<string, RouteTree>;
}

const emptyTree = (): RouteTree => ({ files: new Map(), dirs: new Map() });

function addDir(tree: RouteTree, dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const child = tree.dirs.get(entry.name) ?? emptyTree();
      tree.dirs.set(entry.name, child);
      addDir(child, path);
    } else if (entry.isFile()) {
      tree.files.set(entry.name, path);
    }
  }
}

function addFile(tree: RouteTree, route: FileRoute, prefix: string, option: string): void {
  const fail = (problem: string): never => {
    throw new Error(`whippet: ${option}: ${route.path}: ${problem}.`);
  };
  const path = prefix === "" ? route.path : route.path.slice(prefix.length);
  if (!route.path.startsWith(`${prefix}/`) && !(prefix === "" && route.path === "/")) {
    fail(`a route here must start with ${prefix}/. Give the full URL path, for example ${prefix}/stats`);
  }
  const parts = path.split("/").filter((part) => part !== "");
  if (parts.some((part) => part === "." || part === "..")) fail("a route path may not contain . or .. segments");
  const name = `${parts.pop() ?? "index"}${extname(route.file)}`;
  let node = tree;
  for (const part of parts) {
    const child = node.dirs.get(part) ?? emptyTree();
    node.dirs.set(part, child);
    node = child;
  }
  node.files.set(name, resolve(route.file));
}

/**
 * Merges route sources into one tree. Folder sources must be named `folderName` (`pages` or `api`), because the
 * URL and the compiler's `@route` rule depend on it. `prefix` is the URL every route of the tree starts with
 * (`/api` for server routes); `option` names the config key in errors.
 *
 * @example
 * ```ts
 * const tree = routeTree(["/repo/base/app/pages", "/repo/site/app/pages"], { folderName: "pages", prefix: "", option: "pages" });
 * tree.files.get("index.whip"); // "/repo/site/app/pages/index.whip"
 * ```
 */
export function routeTree(
  sources: readonly RouteSource[],
  where: { readonly folderName: string; readonly prefix: string; readonly option: string },
): RouteTree {
  const tree = emptyTree();
  for (const source of sources) {
    if (typeof source !== "string") {
      addFile(tree, source, where.prefix, where.option);
      continue;
    }
    const dir = resolve(source);
    if (basename(dir) !== where.folderName) {
      throw new Error(
        `whippet: ${where.option}: ${dir}: the folder must be named "${where.folderName}". Rename it, or move the files into a "${where.folderName}" folder.`,
      );
    }
    addDir(tree, dir);
  }
  return tree;
}

/**
 * Turns a `pages`, `api`, `middleware` or `public` option into absolute sources: one folder or a list,
 * relative paths against `root`.
 *
 * @example
 * ```ts
 * sourcesOf("/repo/site", "app/pages"); // ["/repo/site/app/pages"]
 * ```
 */
export function sourcesOf<Source extends RouteSource>(root: string, option: string | readonly Source[]): Source[] {
  const list: readonly Source[] | readonly string[] = typeof option === "string" ? [option] : option;
  return list.map((source) => {
    if (typeof source === "string") {
      // A string is always a valid `Source`: both `RouteSource` and `string` include it.
      return resolve(root, source) as Source;
    }
    // Only FileRoute objects reach here, and Source includes them.
    return { path: source.path, file: isAbsolute(source.file) ? source.file : resolve(root, source.file) } as Source;
  });
}
