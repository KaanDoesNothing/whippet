/**
 * The file watcher of `whippet dev`: one recursive `fs.watch` on the project, filtered to source files and
 * `public/`, with changes collected over a short delay so that a save touching several files (or an editor
 * writing a file twice) causes one rebuild.
 */
import { watch } from "node:fs";
import { IGNORED_DIRS } from "./project";

/** Source extensions that change what the app serves. */
const WATCHED_EXTENSIONS = /\.(?:whip|md|ts|tsx|mts|js|mjs|cjs|json|css|scss|sass|less)$/i;

/**
 * Whether a change to `path` (relative to the project, either separator) should rebuild the app: any file under
 * `public/`, and source files outside dependency, build and dot folders.
 *
 * @example
 * ```ts
 * isWatched("app/pages/index.whip"); // true
 * isWatched("node_modules/x/index.ts"); // false
 * ```
 */
export function isWatched(path: string): boolean {
  const parts = path.split(/[\\/]/);
  const dirs = parts.slice(0, -1);
  if (dirs.some((dir) => IGNORED_DIRS.has(dir) || dir.startsWith("."))) return false;
  return parts[0] === "public" || WATCHED_EXTENSIONS.test(path);
}

/**
 * Watches `root` and calls `onChange` with the changed paths once no change arrived for `delay` milliseconds.
 * Returns a function that stops watching.
 *
 * @example
 * ```ts
 * const stop = watchProject("/repo/site", (paths) => console.log("changed", paths));
 * ```
 */
export function watchProject(root: string, onChange: (paths: string[]) => void, delay = 80): () => void {
  let pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watcher = watch(root, { recursive: true }, (_event, filename) => {
    // Node may pass `null` when the platform does not report a name; treat it as "something changed".
    const path = filename ?? "";
    if (path !== "" && !isWatched(path)) return;
    pending.add(path);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const paths = [...pending];
      pending = new Set();
      onChange(paths);
    }, delay);
  });
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}
