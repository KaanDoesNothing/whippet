/**
 * `whippet.config.ts` (decisions 0004 and 0114): the config file of a Whippet project exports exactly the options
 * of the Elysia plugin, so `whippet dev` reads the same object an existing app passes to `app.use(whippet(config))`.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { configureContent } from "./content/registry";
import { i18nOf } from "./i18n/config";
import { importInProject } from "./db/root";
import { checkSiteUrl } from "./router/site";
import { configureSite } from "./router/site-url";
import type { WhippetOptions } from "./elysia";
import type { ModuleConfig, ModuleEntry } from "./modules/index";

export { runtimeConfig } from "./runtime-config";
export type { JsonValue, RuntimeConfigOption } from "./runtime-config";
// One duration and one size format for every option (docs/conventions.md, decision 0622).
export type { DurationString } from "./session/duration";
export type { SizeString } from "./server/size";
// The `head` key's types live with the other config types; `whippet-lang/modules` re-exports them for `addHead`.
export type { HeadLink, HeadMeta, HeadOptions, HeadScript } from "./server/head-tags";
// The `cdn` key (decisions 0743 and 0744), for purgers written in their own module.
export type { CacheTagHeader, CdnOptions } from "./server/cache-tags";

/**
 * The config keys that shape a project rather than the plugin (decisions 0430 and 0433). `loadConfig` and
 * `createApp` apply them; the `whippet()` plugin alone refuses them.
 *
 * @example
 * ```ts
 * const project: ProjectOptions = { extends: ["../base"], modules: ["./modules/analytics.ts"] };
 * ```
 */
export interface ProjectOptions {
  /** Modules, run in order at startup: `defineModule()` results, with options or not, or paths to module files. */
  readonly modules?: readonly ModuleEntry[];
  /** Layers this project extends: folders (relative to this file) or package names. Later entries win. */
  readonly extends?: string | readonly string[];
}

/**
 * A project's configuration: the options of the `whippet()` plugin.
 *
 * @example
 * ```ts
 * const config: WhippetConfig = { secret: Bun.env.WHIPPET_SECRET ?? "", pages: "./app/pages" };
 * ```
 */
export type WhippetConfig = WhippetOptions & ProjectOptions & ModuleConfig;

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

/**
 * Config file names, in the order they are looked for.
 *
 * @example
 * ```ts
 * const found = CONFIG_FILES.find((name) => existsSync(join(root, name))); // "whippet.config.ts"
 * ```
 */
export const CONFIG_FILES = ["whippet.config.ts", "whippet.config.js"] as const;

/**
 * Imports the project's `whippet.config.ts` (or `.js`) from `root` and returns its default export, with its layers
 * and modules applied (decisions 0430 and 0433). Without a config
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
  // Databases defined in the project resolve their paths against it, wherever the process runs (decision 0886).
  const module: unknown = await importInProject(root, () => import(pathToFileURL(path).href));
  const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (typeof config !== "object" || config === null || !("secret" in config)) {
    throw new TypeError(`${path} must export default defineConfig({ secret, ... }).`);
  }
  // Layers and modules (decisions 0430 and 0433), loaded on demand: they import this file's CONFIG_FILES.
  const { resolveProject } = await import("./modules/project");
  // The file's own type check (defineConfig) gives it the WhippetConfig shape; `whippet()` validates the values.
  const resolved = await resolveProject(config as WhippetConfig, root);
  // Collections read the config's schemas, as they do inside the app, in scripts and unit tests that only load the
  // config; before, `content("blog")` there skipped validation while its type promised decoded data (decision 0912).
  configureContent({
    root: resolved.root === undefined ? root : resolve(root, resolved.root),
    content: resolved.content ?? {},
    markdown: resolved.markdown ?? {},
    // And the languages of collections with `i18n: true` (decision 0922).
    i18n: i18nOf(resolved),
  });
  // And `siteUrl()` answers with `site.url` there, rather than a localhost link (decision 0912).
  if (resolved.site !== undefined) {
    configureSite({ url: checkSiteUrl(resolved.site.url), production: resolved.production ?? false });
  }
  return resolved;
}
