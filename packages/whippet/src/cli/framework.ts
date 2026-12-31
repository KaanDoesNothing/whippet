/**
 * Builds a project's Elysia app the same way for `whippet dev` and the entry `whippet build` writes: the config,
 * the generated app, then the optional `app/server.ts` (decision 0121).
 */
import type { AnyElysia } from "elysia";
import { pathToFileURL } from "node:url";
import { createApp } from "../app";
import { loadConfig, type WhippetConfig } from "../config";
import { applyServer, serverEntry } from "./project";
import { layerServerEntry } from "../modules/project";

/**
 * The two functions of the framework core that the CLI drives: `loadConfig` from `whippet-lang/config` and
 * `createApp` from `whippet-lang/app`. A parameter rather than an import, so the CLI can be tested with a small
 * stand-in and the commands never depend on how routes are found.
 *
 * @example
 * ```ts
 * const framework: Framework<WhippetConfig> = { loadConfig, createApp };
 * ```
 */
export interface Framework<Config> {
  readonly loadConfig: (root: string) => Promise<Config>;
  readonly createApp: (config: Config, options: { root: string; dev?: boolean }) => Promise<AnyElysia>;
}

/**
 * Loads the config of the project at `root`, creates its app and applies `app/server.ts` when it exists.
 *
 * @example
 * ```ts
 * const app = await buildApp(defaultFramework, "/repo/site", true);
 * app.listen(3000);
 * ```
 */
export async function buildApp<Config>(framework: Framework<Config>, root: string, dev: boolean): Promise<AnyElysia> {
  const config = await framework.loadConfig(root);
  const app = await framework.createApp(config, { root, dev });
  // A layer's app/server.ts applies when the project has none (decision 0433).
  const entry = serverEntry(root) ?? layerServerEntry(config);
  if (entry === null) return app;
  return applyServer(app, await import(pathToFileURL(entry).href), "app/server.ts");
}

function hasFunction<Key extends string>(value: unknown, key: Key): value is Record<Key, unknown> {
  return typeof value === "object" && value !== null && key in value && typeof Reflect.get(value, key) === "function";
}

/**
 * The framework core of this package: `loadConfig` from `whippet-lang/config` and `createApp` from
 * `whippet-lang/app`.
 *
 * @example
 * ```ts
 * const app = await buildApp(defaultFramework, process.cwd(), false);
 * ```
 */
export const defaultFramework: Framework<WhippetConfig> = { loadConfig, createApp };

/**
 * Imports a module that exports `loadConfig` and `createApp` (a test stand-in, or a project's own framework
 * module) and checks that it does.
 *
 * @example
 * ```ts
 * const framework = await importFramework("/repo/test/fixtures/fake-framework.ts");
 * ```
 */
export async function importFramework(path: string): Promise<Framework<unknown>> {
  const module: unknown = await import(pathToFileURL(path).href);
  if (!hasFunction(module, "loadConfig") || !hasFunction(module, "createApp")) {
    throw new TypeError(`${path} must export the functions loadConfig and createApp.`);
  }
  // Both were checked to be functions; their signatures are the documented contract of Framework.
  return module as unknown as Framework<unknown>;
}
