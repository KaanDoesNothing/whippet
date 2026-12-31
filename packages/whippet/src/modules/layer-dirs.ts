/**
 * The same folder in every layer (decision 0484): `app/locales`, `app/content` and `app/tasks` of the layers a
 * project extends, merged by file with the project winning, like pages.
 */
import { isAbsolute, join, relative, resolve } from "node:path";
import { scanTasks, type TaskTable } from "../tasks/task";
import { projectAt } from "./project";

/**
 * `dir` (a folder of the project at `root`) and the same folder in each of the project's layers, lowest priority
 * first and the project's own last. Only `dir` when the project has no layers or `dir` is outside it. Folders
 * that do not exist are kept: callers read missing ones as empty.
 *
 * @example
 * ```ts
 * layeredDirs("/repo/site", "/repo/site/app/locales"); // ["/repo/base/app/locales", "/repo/site/app/locales"]
 * ```
 */
export function layeredDirs(root: string, dir: string): string[] {
  const layers = projectAt(root)?.layers;
  const inside = relative(resolve(root), resolve(dir));
  if (layers === undefined || inside.startsWith("..") || isAbsolute(inside)) return [dir];
  // The project's own root is the last layer; its folder is `dir` itself.
  return [...layers.slice(0, -1).map((layer) => join(layer, inside)), dir];
}

/**
 * The tasks of `dir` and of the same folder in each layer; a task the project defines replaces a layer's of the
 * same name.
 *
 * @example
 * ```ts
 * layeredTasks("/repo/site", "/repo/site/app/tasks"); // Map { "cleanup" => "/repo/base/app/tasks/cleanup.ts" }
 * ```
 */
export function layeredTasks(root: string, dir: string): TaskTable {
  const table = new Map<string, string>();
  for (const folder of layeredDirs(root, dir)) for (const [name, file] of scanTasks(folder)) table.set(name, file);
  return table;
}
