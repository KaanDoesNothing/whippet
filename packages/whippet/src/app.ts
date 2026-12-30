/**
 * A Whippet project as an Elysia app (decision 0114): what `whippet dev` and `whippet start` serve. It is the
 * plugin with the project's conventions filled in, so a fresh project and an existing app that mounts the same
 * pages behave the same.
 */
import { Elysia, type AnyElysia } from "elysia";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { WhippetConfig } from "./config";
import { whippet } from "./elysia";

/**
 * Options of {@link createApp}.
 *
 * @example
 * ```ts
 * const options: CreateAppOptions = { root: process.cwd(), dev: true };
 * ```
 */
export interface CreateAppOptions {
  /** The project folder: `pages`, `public` and a relative config `root` resolve against it. */
  readonly root: string;
  /** Development mode: error details in responses. Defaults to `false`, unless the config sets `production`. */
  readonly dev?: boolean;
}

/**
 * Creates the Elysia app of a project: the `whippet()` plugin with `app/pages` and `public/` mounted when they
 * exist, unless the config names other directories. Typed `AnyElysia`, because the plugin adds route context that
 * a plain `Elysia` type cannot hold. The `.whip` loader must already be registered (a
 * `bunfig.toml` preload, or `whippet dev`).
 *
 * @example
 * ```ts
 * import { createApp } from "whippet-lang/app";
 * import { loadConfig } from "whippet-lang/config";
 *
 * const root = import.meta.dir;
 * const app = await createApp(await loadConfig(root), { root });
 * app.listen(3000);
 * ```
 */
export async function createApp(config: WhippetConfig, options: CreateAppOptions): Promise<AnyElysia> {
  const root = resolve(options.root, config.root ?? ".");
  const pages = config.pages ?? (existsSync(resolve(root, "app/pages")) ? "app/pages" : undefined);
  const publicDir = config.public ?? (existsSync(resolve(root, "public")) ? "public" : undefined);
  const plugin = whippet({
    ...config,
    root,
    ...(pages === undefined ? {} : { pages }),
    ...(publicDir === undefined ? {} : { public: publicDir }),
    production: config.production ?? options.dev !== true,
  });
  // Async to keep room for work at startup, such as building styles in milestone 4, without changing the contract.
  return Promise.resolve(new Elysia().use(plugin));
}
