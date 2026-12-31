/**
 * The components folders of a project's layers and modules (decision 0436), for auto-imports. Explicit imports
 * stay the default; this registry only says where components live.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_FILES, loadConfig } from "../config";
import type { ComponentsDir } from "./define";
import { projectOf } from "./project";

/**
 * The components folders added by layers (`app/components` of each, base first) and by modules'
 * `addComponentsDir()`, for the project at `root`. The project's own `app/components` is included when it has
 * layers or modules. Empty for a project without either.
 *
 * @example
 * ```ts
 * await componentsDirs("/repo/site"); // [{ dir: "/repo/base/app/components" }, { dir: "/repo/site/app/components" }]
 * ```
 */
export async function componentsDirs(root: string): Promise<readonly ComponentsDir[]> {
  return projectOf(await loadConfig(root))?.components ?? [];
}

/**
 * Applies the layers and modules of the project at `root`, when it has a config file, so `.whippet/layers.json`
 * and `.whippet/modules.d.ts` are current before `whippet check` reads them. Returns the error message when the
 * config fails to load, `null` otherwise.
 *
 * @example
 * ```ts
 * const problem = await prepareCheck(process.cwd());
 * ```
 */
export async function prepareCheck(root: string): Promise<string | null> {
  if (!CONFIG_FILES.some((file) => existsSync(join(root, file)))) return null;
  try {
    await loadConfig(root);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
