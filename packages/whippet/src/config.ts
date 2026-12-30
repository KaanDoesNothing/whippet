/**
 * `whippet.config.ts` (decisions 0004 and 0114): the config file of a Whippet project exports exactly the options
 * of the Elysia plugin, so `whippet dev` reads the same object an existing app passes to `app.use(whippet(config))`.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { WhippetOptions } from "./elysia";

/**
 * A project's configuration: the options of the `whippet()` plugin.
 *
 * @example
 * ```ts
 * const config: WhippetConfig = { secret: Bun.env.WHIPPET_SECRET ?? "", pages: "./app/pages" };
 * ```
 */
export type WhippetConfig = WhippetOptions;

/**
 * Types the default export of `whippet.config.ts`. Returns its argument unchanged.
 *
 * @example
 * ```ts
 * // whippet.config.ts
 * import { defineConfig } from "whippet-lang/config";
 *
 * export default defineConfig({
 *   secret: Bun.env.WHIPPET_SECRET ?? "",
 *   session: {},
 * });
 * ```
 */
export function defineConfig(config: WhippetConfig): WhippetConfig {
  return config;
}

/** Config file names, in the order they are looked for. */
export const CONFIG_FILES = ["whippet.config.ts", "whippet.config.js"] as const;

/**
 * Imports the project's `whippet.config.ts` (or `.js`) from `root` and returns its default export. Without a config
 * file the secret comes from the `WHIPPET_SECRET` environment variable; the plugin refuses to start when it is
 * missing or shorter than 32 bytes.
 *
 * @example
 * ```ts
 * const config = await loadConfig(process.cwd());
 * const app = await createApp(config, { root: process.cwd() });
 * ```
 */
export async function loadConfig(root: string): Promise<WhippetConfig> {
  const name = CONFIG_FILES.find((file) => existsSync(join(root, file)));
  // Without a config file there is no `context` option. That is only valid while the app's `Context` has no
  // required fields, which a type check cannot know here (an app that augments Context needs a config file).
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- needed once an app augments Context.
  if (name === undefined) return { secret: Bun.env.WHIPPET_SECRET ?? "" } as WhippetConfig;
  const path = resolve(root, name);
  const module: unknown = await import(pathToFileURL(path).href);
  const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (typeof config !== "object" || config === null || !("secret" in config)) {
    throw new TypeError(`${path} must export default defineConfig({ secret, ... }).`);
  }
  // The file's own type check (defineConfig) gives it the WhippetConfig shape; `whippet()` validates the values.
  return config as WhippetConfig;
}
