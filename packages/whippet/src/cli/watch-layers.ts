/**
 * `whippet dev` watches the layers of a project too (decision 0433). The app process writes the layer folders to
 * `.whippet/layers.json` each time it starts; the dev server reads that list after every restart and watches any
 * folder outside the project it has not watched yet.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { watchProject } from "./watch";

/**
 * The layer folders listed in `root/.whippet/layers.json`, outside `root`, or `[]` without that file.
 *
 * @example
 * ```ts
 * listedLayers("/repo/site"); // ["/repo/base"]
 * ```
 */
export function listedLayers(root: string): string[] {
  const file = join(root, ".whippet", "layers.json");
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const list: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "layers") : undefined;
    if (!Array.isArray(list)) return [];
    return list
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => resolve(entry))
      .filter((dir) => {
        const path = relative(resolve(root), dir);
        return path.startsWith("..") && existsSync(dir);
      });
  } catch {
    // A file being written while it is read; the next restart reads it again.
    return [];
  }
}

/**
 * Watches `root` like `watchProject`, plus the layer folders listed by the app. Call `refresh()` after the app
 * (re)started to pick up new layers.
 *
 * @example
 * ```ts
 * const watcher = watchWithLayers(root, () => void schedule());
 * watcher.refresh();
 * ```
 */
export function watchWithLayers(
  root: string,
  onChange: (paths: string[]) => void,
  delay?: number,
): { refresh: () => void; stop: () => void } {
  const stops = new Map<string, () => void>([[resolve(root), watchProject(root, onChange, delay)]]);
  return {
    refresh() {
      for (const dir of listedLayers(root)) {
        if (!stops.has(dir)) stops.set(dir, watchProject(dir, onChange, delay));
      }
    },
    stop() {
      for (const stop of stops.values()) stop();
      stops.clear();
    },
  };
}
