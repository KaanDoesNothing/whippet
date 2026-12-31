/**
 * Picks what makes a build's browser scripts (decision 0476): `vite build` when the config has `vite`, else
 * `Bun.build`. Vite's module is imported only then, so projects without Vite never load it.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bunScripts, type BrowserScripts } from "../client/scripts";
import { CONFIG_FILES } from "../config";
import { viteConfigFile } from "../vite/option";

/**
 * The `vite` key of the project's config file, or `undefined` without one. Only that key is read, so a config the
 * build does not otherwise check (no `secret` yet, for example) still builds.
 *
 * @example
 * ```ts
 * const vite = await configVite("/repo/site"); // true
 * ```
 */
export async function configVite(root: string): Promise<unknown> {
  const name = CONFIG_FILES.find((file) => existsSync(join(root, file)));
  if (name === undefined) return undefined;
  const module: unknown = await import(pathToFileURL(join(root, name)).href);
  const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  return typeof config === "object" && config !== null ? Reflect.get(config, "vite") : undefined;
}

/**
 * The browser scripts of a build for the config's `vite` value.
 *
 * @example
 * ```ts
 * const scripts = await browserScripts(root, config?.vite);
 * await scripts.runtime();
 * ```
 */
export async function browserScripts(root: string, vite: unknown): Promise<BrowserScripts> {
  const config = viteConfigFile(vite);
  if (config === null) return bunScripts;
  try {
    Bun.resolveSync("vite", root);
  } catch {
    throw new Error("whippet: vite: Vite is not installed. Run `bun add -d vite`, or remove `vite` from the config.");
  }
  const { viteScripts } = await import("../vite/scripts");
  return viteScripts({ root, ...(config === undefined ? {} : { config }) });
}
