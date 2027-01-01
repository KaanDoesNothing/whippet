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
import { applyModulePlugins, resolveProject } from "./modules/project";
import { layeredDirs } from "./modules/layer-dirs";

export { defineRoute } from "./router/api-route";
export type { ApiContext, ApiHandler, ApiResult, DefinedRoute, RouteDefinition } from "./router/api-route";
export { defineMiddleware } from "./router/middleware";
export { defineTask, runTask } from "./tasks/task";
export type { RunTaskOptions, TaskDefinition, TaskEvent } from "./tasks/task";
export type { Middleware, MiddlewareContext } from "./router/middleware";
export type { ErrorPageProps } from "./router/error-page";
export type { SiteOptions } from "./router/site";
export { siteUrl } from "./router/site-url";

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
 * Creates the Elysia app of a project: the `whippet()` plugin with `app/pages`, `app/api`, `app/middleware` and
 * `public/` mounted when they exist, unless the config names other directories. Typed {@link WhippetApp}, so routes added to it see `session`,
 * `whippet` and `render` (decision 0130). The `.whip` loader must already be registered (a `bunfig.toml` preload,
 * or `whippet dev`).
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
export async function createApp(given: WhippetConfig, options: CreateAppOptions): Promise<WhippetApp> {
  // Layers and modules (decisions 0430 and 0433); a config from loadConfig already has them applied.
  const config = await resolveProject(given, options.root);
  const root = resolve(options.root, config.root ?? ".");
  const pages = config.pages ?? (existsSync(resolve(root, "app/pages")) ? "app/pages" : undefined);
  const publicDir = config.public ?? (existsSync(resolve(root, "public")) ? "public" : undefined);
  // Server routes and global middleware (decisions 0210 and 0212), found the same way as pages.
  const api = config.api ?? (existsSync(resolve(root, "app/api")) ? "app/api" : undefined);
  const middleware = config.middleware ?? (existsSync(resolve(root, "app/middleware")) ? "app/middleware" : undefined);
  // Tasks (decision 0417), found the same way, also when only a layer has them (decision 0484).
  const hasTasks = layeredDirs(root, resolve(root, "app/tasks")).some((dir) => existsSync(dir));
  const tasks = config.tasks ?? (hasTasks ? "app/tasks" : undefined);
  const plugin = whippet({
    ...config,
    root,
    ...(pages === undefined ? {} : { pages }),
    ...(publicDir === undefined ? {} : { public: publicDir }),
    ...(api === undefined ? {} : { api }),
    ...(middleware === undefined ? {} : { middleware }),
    ...(tasks === undefined ? {} : { tasks }),
    production: config.production ?? options.dev !== true,
  });
  // The modules' Elysia plugins, after the Whippet plugin so their routes see `session` (decision 0432).
  return applyModulePlugins(config, new Elysia().use(plugin));
}

/**
 * The type of an Elysia app that uses the Whippet plugin: its routes receive `session`, `whippet` (the resolved
 * context) and `render`, typed. An app made with `new Elysia().use(whippet(config))` is assignable to it, so a
 * function that adds routes to a `WhippetApp` works for a fresh project and an existing app alike (decision 0130).
 *
 * @example
 * ```ts
 * import type { WhippetApp } from "whippet-lang/app";
 *
 * export const signOut = (app: WhippetApp) => app.post("/logout", async ({ session, redirect }) => {
 *   await session.clear();
 *   return redirect("/", 303);
 * });
 * ```
 */
export type WhippetApp = ReturnType<typeof whippet>;

/**
 * Types the function form of `app/server.ts` (decision 0121): the function receives the project's app, already
 * carrying the Whippet plugin, so `session`, `whippet` and `render` are typed in every route it adds. Returns its
 * argument unchanged.
 *
 * @example
 * ```ts
 * // app/server.ts
 * import { defineServer } from "whippet-lang/app";
 *
 * export default defineServer((app) =>
 *   app.post("/logout", async ({ session, redirect }) => {
 *     await session.clear();
 *     return redirect("/", 303);
 *   }),
 * );
 * ```
 */
export function defineServer<Extend extends (app: WhippetApp) => AnyElysia | Promise<AnyElysia>>(
  extend: Extend,
): Extend {
  return extend;
}
