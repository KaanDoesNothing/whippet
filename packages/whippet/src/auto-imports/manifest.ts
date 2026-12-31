/**
 * How the tools that cannot import `whippet.config.ts` learn the auto-imports (decision 0447): the loader and
 * `whippet check` write `.whippet/auto-imports.json` with the resolved folders, helpers and names, and the
 * language server and the ESLint parser read it synchronously. The folders are scanned again on every read, so a
 * new component is known at once; only a change of the config itself waits for the next dev build or check.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkAutoImports, type AutoImportsOptions, type ComponentsFolder, type HelperImports } from "./config";
import { autoImportTable, registeredAutoImports, withRegistered, type AutoImportTable } from "./registry";

/** The manifest's path inside a project. */
export const MANIFEST_PATH = ".whippet/auto-imports.json";

/**
 * The manifest's content.
 *
 * @example
 * ```ts
 * const manifest: AutoImportsManifest = { version: 1, components: [{ dir: "/site/app/components" }], helpers: [], names: ["Card"] };
 * ```
 */
export interface AutoImportsManifest {
  readonly version: 1;
  /** Component folders with absolute paths. */
  readonly components: readonly ComponentsFolder[];
  /** Helpers with `from` resolved to an absolute path, or a package name. */
  readonly helpers: readonly HelperImports[];
  /** Every auto-imported name when the manifest was written, for tools that only need the names. */
  readonly names: readonly string[];
}

const isPath = (from: string): boolean => from.startsWith(".") || isAbsolute(from);

/**
 * Writes the manifest for `options` (already merged with registered modules), or removes it when auto-imports
 * are off, and returns the table.
 *
 * @example
 * ```ts
 * const table = writeManifest("/site", { components: ["app/components"] });
 * ```
 */
export function writeManifest(root: string, options: AutoImportsOptions | null): AutoImportTable | null {
  const path = join(root, MANIFEST_PATH);
  if (options === null) {
    if (existsSync(path)) rmSync(path, { force: true });
    return null;
  }
  scanned.delete(root);
  const table = autoImportTable(root, options);
  const manifest: AutoImportsManifest = {
    version: 1,
    components: (options.components ?? []).map((folder) =>
      typeof folder === "string" ? { dir: resolve(root, folder) } : { ...folder, dir: resolve(root, folder.dir) },
    ),
    helpers: (options.helpers ?? []).map((helper) => ({
      from: isPath(helper.from) ? resolve(root, helper.from) : helper.from,
      names: [...helper.names],
    })),
    names: [...table.keys()].sort(),
  };
  const text = `${JSON.stringify(manifest, null, 2)}\n`;
  let current: string | null = null;
  try {
    current = readFileSync(path, "utf8");
  } catch {
    // Not written yet.
  }
  if (current !== text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return table;
}

/**
 * Reads the manifest of the project at `root`, or `null` when there is none or it cannot be read.
 *
 * @example
 * ```ts
 * readManifest("/site")?.names; // ["Card", "formatDate"]
 * ```
 */
export function readManifest(root: string): AutoImportsManifest | null {
  try {
    const value: unknown = JSON.parse(readFileSync(join(root, MANIFEST_PATH), "utf8"));
    if (typeof value !== "object" || value === null || Reflect.get(value, "version") !== 1) return null;
    // Written by writeManifest in this shape; an older or broken file fails the version check above.
    return value as AutoImportsManifest;
  } catch {
    return null;
  }
}

/**
 * The project folder of a file that has an auto-imports manifest: the nearest folder above it with
 * `.whippet/auto-imports.json`, or `null`.
 *
 * @example
 * ```ts
 * manifestRoot("/site/app/pages/index.whip"); // "/site"
 * ```
 */
export function manifestRoot(file: string): string | null {
  let dir = dirname(resolve(file));
  for (;;) {
    if (existsSync(join(dir, MANIFEST_PATH))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * The auto-import table for a file, from the manifest of its project, with the folders scanned at most once a
 * second (a check of many files scans once; a new component shows up in the editor a moment later); `null` when
 * its project has none. Synchronous, for `whippet check` and the language server.
 *
 * @example
 * ```ts
 * const table = tableForFile("/site/app/pages/index.whip");
 * ```
 */
export function tableForFile(file: string, now = Date.now()): AutoImportTable | null {
  const root = manifestRoot(file);
  if (root === null) return null;
  const known = scanned.get(root);
  if (known !== undefined && now - known.at < RESCAN_MS) return known.table;
  const manifest = readManifest(root);
  const table =
    manifest === null ? null : autoImportTable(root, { components: manifest.components, helpers: manifest.helpers });
  scanned.set(root, { at: now, table });
  return table;
}

const RESCAN_MS = 1000;
const scanned = new Map<string, { readonly at: number; readonly table: AutoImportTable | null }>();

/**
 * The `autoImports` option of the project's config, read only when the config file mentions it, so projects
 * without auto-imports never import their config just for this. `null` when absent.
 *
 * @example
 * ```ts
 * const options = await configAutoImports("/site");
 * ```
 */
export async function configAutoImports(root: string): Promise<AutoImportsOptions | null> {
  const name = ["whippet.config.ts", "whippet.config.js"].find((file) => existsSync(join(root, file)));
  if (name === undefined) return null;
  const path = resolve(root, name);
  if (!readFileSync(path, "utf8").includes("autoImports")) return null;
  const module: unknown = await import(pathToFileURL(path).href);
  const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  return checkAutoImports(
    typeof config === "object" && config !== null ? Reflect.get(config, "autoImports") : undefined,
  );
}

let cached: { readonly root: string; readonly version: number; readonly table: AutoImportTable | null } | null = null;

/**
 * The table the loader uses for the project at `root`: the config's `autoImports`, the component folders of its
 * layers and modules (`addComponentsDir`, decision 0436) and what was registered in this process, built once per
 * process and again after each registration. Writes the manifest for the other tools. Layers and modules only add
 * folders once the config has `autoImports` (even `{}`): auto-imports stay off until a project turns them on.
 *
 * @example
 * ```ts
 * const table = await projectAutoImports(root);
 * ```
 */
export async function projectAutoImports(
  root: string,
  folders: (root: string) => Promise<readonly ComponentsFolder[]> = moduleFolders,
): Promise<AutoImportTable | null> {
  const version = registeredAutoImports().version;
  if (cached?.root === root && cached.version === version) return cached.table;
  const own = await configAutoImports(root);
  const options = own === null ? null : { ...own, components: [...(own.components ?? []), ...(await folders(root))] };
  const table = writeManifest(root, withRegistered(options));
  cached = { root, version, table };
  return table;
}

/** The folders layers and modules add; imported on demand, since most projects have neither. */
async function moduleFolders(root: string): Promise<readonly ComponentsFolder[]> {
  const { componentsDirs } = await import("../modules/registry");
  return componentsDirs(root);
}

/**
 * Forgets the loader's cached table; for tests.
 *
 * @example
 * ```ts
 * afterEach(() => resetProjectAutoImports());
 * ```
 */
export function resetProjectAutoImports(): void {
  cached = null;
}
