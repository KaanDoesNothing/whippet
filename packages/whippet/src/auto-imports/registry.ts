/**
 * The table of auto-imported names (decision 0445): which name comes from which file or module. It is built from
 * the config's `autoImports` and from what modules registered with {@link registerAutoImports} (a module's
 * `addComponentsDir` calls it), so both feed one registry.
 */
import { readdirSync, statSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { AutoImportsOptions, ComponentsFolder, HelperImports } from "./config";

/**
 * One auto-imported name.
 *
 * @example
 * ```ts
 * const card: AutoImport = { name: "Card", kind: "component", from: "/repo/site/app/components/Card.whip" };
 * ```
 */
export interface AutoImport {
  readonly name: string;
  readonly kind: "component" | "helper";
  /** An absolute file path, or a package specifier for helpers from a package. */
  readonly from: string;
}

/**
 * Auto-imported names by name.
 *
 * @example
 * ```ts
 * table.get("Card")?.from; // "/repo/site/app/components/Card.whip"
 * ```
 */
export type AutoImportTable = ReadonlyMap<string, AutoImport>;

const dirs = new Map<string, ComponentsFolder>();
const helpers: HelperImports[] = [];
let version = 0;

/**
 * Adds a folder of components (a path, absolute or relative to the working directory) or a module's helpers to
 * the auto-imports of this process, as the config's `autoImports` would. Modules call it from their setup, before
 * templates compile.
 *
 * @example
 * ```ts
 * registerAutoImports(join(import.meta.dir, "components"));
 * registerAutoImports({ dir: join(import.meta.dir, "ui"), prefix: "Ui" });
 * registerAutoImports({ from: "my-module/helpers", names: ["formatDate"] });
 * ```
 */
export function registerAutoImports(entry: string | ComponentsFolder | HelperImports): void {
  if (typeof entry === "string") dirs.set(resolve(entry), { dir: resolve(entry) });
  else if ("dir" in entry)
    dirs.set(`${resolve(entry.dir)}|${entry.prefix ?? ""}`, { ...entry, dir: resolve(entry.dir) });
  else helpers.push({ from: entry.from, names: [...entry.names] });
  version += 1;
}

/**
 * Forgets everything {@link registerAutoImports} added; for tests.
 *
 * @example
 * ```ts
 * afterEach(() => clearRegisteredAutoImports());
 * ```
 */
export function clearRegisteredAutoImports(): void {
  dirs.clear();
  helpers.length = 0;
  version += 1;
}

/**
 * What modules registered so far, and a counter that changes with every registration.
 *
 * @example
 * ```ts
 * registeredAutoImports().components; // ["/repo/node_modules/my-module/components"]
 * ```
 */
export function registeredAutoImports(): {
  readonly components: readonly ComponentsFolder[];
  readonly helpers: readonly HelperImports[];
  readonly version: number;
} {
  return { components: [...dirs.values()], helpers: [...helpers], version };
}

const COMPONENT_FILE = /^[A-Z][A-Za-z0-9]*\.whip$/;
const SKIPPED = new Set(["node_modules", ".git", ".whippet", ".vercel", "dist"]);

function componentFiles(dir: string, found: string[]): void {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    // A folder that does not exist (yet) has no components.
    return;
  }
  for (const entry of entries.sort()) {
    if (SKIPPED.has(entry)) continue;
    const path = join(dir, entry);
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isDirectory() === true) componentFiles(path, found);
    else if (stat?.isFile() === true && COMPONENT_FILE.test(entry)) found.push(path);
  }
}

const isPath = (from: string): boolean => from.startsWith(".") || isAbsolute(from);

/**
 * Builds the table for a project: every PascalCase `.whip` file in the component folders (searched recursively)
 * and every listed helper. Two sources for one name stop the build with the config error format.
 *
 * @example
 * ```ts
 * const table = autoImportTable("/repo/site", { components: ["app/components"] });
 * ```
 */
export function autoImportTable(root: string, options: AutoImportsOptions): Map<string, AutoImport> {
  const table = new Map<string, AutoImport>();
  const add = (entry: AutoImport): void => {
    const known = table.get(entry.name);
    if (known !== undefined && known.from !== entry.from) {
      throw new TypeError(
        `whippet: autoImports: ${entry.name} comes from both ${known.from} and ${entry.from}. ` +
          `Rename one, or import it explicitly with @import.`,
      );
    }
    table.set(entry.name, entry);
  };
  for (const folder of options.components ?? []) {
    const { dir, prefix = "" } = typeof folder === "string" ? { dir: folder } : folder;
    const files: string[] = [];
    componentFiles(resolve(root, dir), files);
    for (const file of files) add({ name: prefix + basename(file, ".whip"), kind: "component", from: file });
  }
  for (const helper of options.helpers ?? []) {
    const from = isPath(helper.from) ? resolve(root, helper.from) : helper.from;
    for (const name of helper.names) add({ name, kind: "helper", from });
  }
  return table;
}

/**
 * Merges the config's options with what modules registered.
 *
 * @example
 * ```ts
 * const options = withRegistered(config.autoImports ?? null);
 * ```
 */
export function withRegistered(options: AutoImportsOptions | null): AutoImportsOptions | null {
  const registered = registeredAutoImports();
  if (options === null && registered.components.length === 0 && registered.helpers.length === 0) return null;
  return {
    components: [...(options?.components ?? []), ...registered.components],
    helpers: [...(options?.helpers ?? []), ...registered.helpers],
  };
}
