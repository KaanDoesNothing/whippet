/**
 * Auto-imported names for the parser (decision 0447). `whippet dev`, the loader and `whippet check` write the
 * project's `.whippet/auto-imports.json`; the parser reads its `names` so `no-undef` accepts components and
 * helpers a template uses without `@import`. A local declaration still shadows them, as in the compiled module.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** Where the manifest lives inside a project. */
const MANIFEST = join(".whippet", "auto-imports.json");

/**
 * The auto-imported names for the file at `filePath`: the `names` of the nearest manifest above it, or `[]`.
 *
 * @example
 * ```ts
 * autoImportNames("/site/app/pages/index.whip"); // ["Card", "formatDate"]
 * ```
 */
export function autoImportNames(filePath: string): string[] {
  let dir = dirname(resolve(filePath));
  for (;;) {
    const path = join(dir, MANIFEST);
    if (existsSync(path)) return namesIn(path);
    const parent = dirname(dir);
    if (parent === dir) return [];
    dir = parent;
  }
}

function namesIn(path: string): string[] {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    const names: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "names") : undefined;
    return Array.isArray(names) ? names.filter((name): name is string => typeof name === "string") : [];
  } catch {
    // A manifest being written or broken: no auto-imports until it is readable again.
    return [];
  }
}
