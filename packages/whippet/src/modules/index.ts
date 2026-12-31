/**
 * `whippet-lang/modules` (decision 0430): `defineModule()` and the types a module author needs.
 *
 * @example
 * ```ts
 * import { defineModule } from "whippet-lang/modules";
 * ```
 */
export {
  defineModule,
  isModule,
  type BuildInfo,
  type ComponentsDir,
  type ModuleDefinition,
  type ModuleEntry,
  type ModuleHookName,
  type ModuleHooks,
  type ModuleHost,
  type ModuleMeta,
  type ModulePlugin,
  type ModuleTemplate,
  type ModuleUse,
  type WhippetModule,
} from "./define";
export { componentsDirs } from "./registry";
export type { MakeFile, MakeGenerator, MakeInput } from "../cli/generate/types";
export { mergeConfig } from "./merge";
export type { FileRoute, RouteSource } from "../router/sources";
export type { HeadLink, HeadMeta, HeadOptions, HeadScript } from "../server/head-tags";

/**
 * Config keys of modules (their `meta.configKey`). A module augments it so `defineConfig` accepts its key:
 *
 * @example
 * ```ts
 * declare module "whippet-lang/modules" {
 *   interface ModuleConfig {
 *     analytics?: { id?: string };
 *   }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- empty on purpose: modules add keys by augmentation.
export interface ModuleConfig {}
