/**
 * The `vite` config key (decision 0476): Vite as the project's pipeline for browser scripts. Kept apart from the
 * Vite plugin, so reading the config never imports Vite.
 */

/**
 * `vite: true` uses the project's `vite.config.*` if it has one; `{ config }` names the Vite config file,
 * relative to the project root.
 *
 * @example
 * ```ts
 * export default defineConfig({ vite: { config: "vite.client.ts" } });
 * ```
 */
export type ViteOption = boolean | { readonly config?: string };

/**
 * The Vite config file of a `vite` option, `null` when Vite is off, `undefined` to let Vite find one. Throws on
 * anything else, in the config error format.
 *
 * @example
 * ```ts
 * viteConfigFile({ config: "vite.client.ts" }); // "vite.client.ts"
 * viteConfigFile(true); // undefined
 * ```
 */
export function viteConfigFile(option: unknown): string | undefined | null {
  if (option === undefined || option === false) return null;
  if (option === true) return undefined;
  if (typeof option === "object" && option !== null) {
    const config: unknown = Reflect.get(option, "config");
    if (config === undefined) return undefined;
    if (typeof config === "string" && config !== "") return config;
  }
  throw new TypeError(
    "whippet: vite: expected true, false or { config: string }. Name the Vite config file relative to the project root.",
  );
}
