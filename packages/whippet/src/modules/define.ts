/**
 * `defineModule()` and the types a module sees (decision 0430). A module is a function of the project's config
 * that runs once at startup, before the app is created, in `whippet dev`, `build` and `start`.
 */
import type { AnyElysia } from "elysia";
import type { WhippetConfig } from "../config";
import type { FileRoute } from "../router/sources";
import type { HeadOptions } from "../server/head-tags";
import type { MakeGenerator } from "../cli/generate/types";

/**
 * What `addPlugin()` takes: an Elysia instance, mounted with `app.use()`, or a function that receives the app and
 * returns it, exactly like the default export of `app/server.ts` (decision 0121).
 *
 * @example
 * ```ts
 * const plugin: ModulePlugin = new Elysia().get("/api/ping", () => "pong");
 * ```
 */
export type ModulePlugin = AnyElysia | ((app: AnyElysia) => AnyElysia | Promise<AnyElysia>);

/**
 * A generated file under `.whippet/`, written after every module has run.
 *
 * @example
 * ```ts
 * const template: ModuleTemplate = { filename: "analytics/id.txt", contents: () => "UA-1" };
 * ```
 */
export interface ModuleTemplate {
  /** Path under `.whippet/`, with `/` separators and no `..`. */
  readonly filename: string;
  readonly contents: string | (() => string | Promise<string>);
}

/**
 * A folder of components for auto-imports, with an optional name prefix (decision 0436).
 *
 * @example
 * ```ts
 * const dir: ComponentsDir = { dir: "/repo/modules/ui/components", prefix: "Ui" };
 * ```
 */
export interface ComponentsDir {
  readonly dir: string;
  readonly prefix?: string;
}

/**
 * Where `whippet build` is writing, given to the `build:before` and `build:done` hooks.
 *
 * @example
 * ```ts
 * whippet.hook("build:done", ({ outdir }) => console.log(`built into ${outdir}`));
 * ```
 */
export interface BuildInfo {
  readonly root: string;
  readonly outdir: string;
}

/**
 * The hooks a module may register with `whippet.hook()` (decision 0435), and the value each receives.
 *
 * @example
 * ```ts
 * whippet.hook("prerender:routes", ({ paths }) => void paths.push("/feed.xml"));
 * ```
 */
export interface ModuleHooks {
  /** Every module has run; `config` is final. */
  "modules:done": (config: WhippetConfig) => void | Promise<void>;
  /** The app was created, after the modules' plugins and before `app/server.ts`. */
  "app:created": (app: AnyElysia) => void | Promise<void>;
  /** `whippet build` is about to bundle. */
  "build:before": (build: BuildInfo) => void | Promise<void>;
  /** `whippet build` wrote its output folder. */
  "build:done": (build: BuildInfo) => void | Promise<void>;
  /** The paths a build is about to prerender; add or remove some. */
  "prerender:routes": (routes: { paths: string[] }) => void | Promise<void>;
  /** `whippet make` lists its generators; push one to add a kind (decision 0582). */
  "make:generators": (make: { generators: MakeGenerator[] }) => void | Promise<void>;
}

/**
 * The name of a hook.
 *
 * @example
 * ```ts
 * const hook: ModuleHookName = "build:done";
 * ```
 */
export type ModuleHookName = keyof ModuleHooks;

/**
 * The second argument of a module's `setup`: the project, and the functions that extend it. Relative paths are
 * relative to the project root, so a module gives its own files as absolute paths
 * (`join(import.meta.dir, "pages")`).
 *
 * @example
 * ```ts
 * setup(options, whippet) {
 *   whippet.addHead({ script: [{ src: "/analytics.js", defer: true }] });
 *   whippet.addApiRoute({ path: "/api/beacon", file: join(import.meta.dir, "beacon.ts") });
 * }
 * ```
 */
export interface ModuleHost {
  /** The project folder. */
  readonly root: string;
  /** `true` under `whippet dev`, `false` in `build` and `start`. */
  readonly dev: boolean;
  /** The layer folders, base first, the project last (decision 0433). */
  readonly layers: readonly string[];
  /** The config as it is now: layers merged, earlier modules applied. Change it with `extendConfig`. */
  readonly config: WhippetConfig;
  /**
   * Adds defaults to the config: plain objects merge, and the project's own values win. The function form returns
   * a new config and has the last word.
   */
  extendConfig(patch: Partial<WhippetConfig> | ((config: WhippetConfig) => WhippetConfig)): void;
  /** A folder named `pages` whose files become routes; the project's pages win on the same path. */
  addPagesDir(dir: string): void;
  /** One page at a route, for example `{ path: "/admin/stats", file }`. */
  addPage(page: FileRoute): void;
  /** One server route under `/api`, for example `{ path: "/api/beacon", file }`. */
  addApiRoute(route: FileRoute): void;
  /** A global middleware file; module middleware runs before the project's, in module order. */
  addMiddleware(file: string): void;
  /** A folder of static files; the project's `public/` wins on the same path. */
  addPublicDir(dir: string): void;
  /** An Elysia plugin, applied after the Whippet plugin so its routes see `session` and `whippet`. */
  addPlugin(plugin: ModulePlugin): void;
  /** Tags for every page's `@whippetHead`; inline scripts are refused (decision 0434). */
  addHead(head: HeadOptions): void;
  /** A components folder for auto-imports (decision 0436). */
  addComponentsDir(dir: string, options?: { readonly prefix?: string }): void;
  /** A generated file under `.whippet/`; returns its absolute path. */
  addTemplate(template: ModuleTemplate): string;
  /** TypeScript declarations written to `.whippet/modules.d.ts`, which `whippet check` reads. */
  addTypes(declarations: string): void;
  /** Registers a hook. */
  hook<Name extends ModuleHookName>(name: Name, fn: ModuleHooks[Name]): void;
}

/**
 * The identity of a module. `name` appears in errors and must be unique: a second module with the same name
 * replaces the first. `configKey` names the config key whose value is merged into the module's options.
 *
 * @example
 * ```ts
 * const meta: ModuleMeta = { name: "analytics", configKey: "analytics" };
 * ```
 */
export interface ModuleMeta {
  readonly name: string;
  readonly configKey?: string;
}

/**
 * What `defineModule()` takes.
 *
 * @example
 * ```ts
 * const definition: ModuleDefinition<{ id: string }> = { meta: { name: "x" }, setup() {} };
 * ```
 */
export interface ModuleDefinition<Options extends object> {
  readonly meta: ModuleMeta;
  /** Option defaults, or a function of the host that returns them. */
  readonly defaults?: Partial<Options> | ((whippet: ModuleHost) => Partial<Options>);
  /** Runs once at startup. Declared as a method so a module of any options fits in `modules`. */
  setup(options: Options, whippet: ModuleHost): void | Promise<void>;
}

/**
 * A module and the options it was given in `modules: [analytics({ id })]`.
 *
 * @example
 * ```ts
 * const use: ModuleUse<{ id: string }> = analytics({ id: "site-1" });
 * ```
 */
export interface ModuleUse<Options extends object> {
  readonly module: WhippetModule<Options>;
  readonly options: Partial<Options>;
}

/**
 * A defined module: its definition, frozen, and callable with options for `modules`.
 *
 * @example
 * ```ts
 * defineConfig({ secret, modules: [analytics, analytics({ id: "site-1" })] });
 * ```
 */
export interface WhippetModule<Options extends object> extends ModuleDefinition<Options> {
  (options?: Partial<Options>): ModuleUse<Options>;
}

/**
 * One entry of the config's `modules`: a module, a module with options, or the path of a file whose default
 * export is a module (relative to the config file's folder), alone or with options.
 *
 * @example
 * ```ts
 * const modules: readonly ModuleEntry[] = [oauthModule({ ... }), "./modules/analytics.ts", ["./modules/x.ts", { on: true }]];
 * ```
 */
export type ModuleEntry =
  | WhippetModule<object>
  | ModuleUse<object>
  | string
  | readonly [path: string, options: Readonly<Record<string, unknown>>];

/**
 * Defines a module. Returns the definition, frozen and callable with options; nothing runs until the project
 * starts.
 *
 * @example
 * ```ts
 * import { join } from "node:path";
 * import { defineModule } from "whippet-lang/modules";
 *
 * export default defineModule<{ id: string }>({
 *   meta: { name: "analytics", configKey: "analytics" },
 *   defaults: { id: "dev" },
 *   setup(options, whippet) {
 *     whippet.addHead({ meta: [{ name: "analytics-id", content: options.id }] });
 *     whippet.addApiRoute({ path: "/api/beacon", file: join(import.meta.dir, "beacon.ts") });
 *   },
 * });
 * ```
 */
export function defineModule<Options extends object>(definition: ModuleDefinition<Options>): WhippetModule<Options> {
  if (typeof definition.meta.name !== "string" || definition.meta.name === "") {
    throw new TypeError('whippet: modules: a module has no meta.name. Give it one, like meta: { name: "analytics" }.');
  }
  const module: WhippetModule<Options> = Object.assign(
    (options: Partial<Options> = {}): ModuleUse<Options> => Object.freeze({ module, options }),
    {
      meta: Object.freeze({ ...definition.meta }),
      setup: definition.setup.bind(definition),
      ...(definition.defaults === undefined ? {} : { defaults: definition.defaults }),
    },
  );
  return Object.freeze(module);
}

/**
 * Whether a value is a module made by {@link defineModule}.
 *
 * @example
 * ```ts
 * isModule(analytics); // true
 * ```
 */
export function isModule(value: unknown): value is WhippetModule<object> {
  return (
    typeof value === "function" &&
    typeof Reflect.get(value, "setup") === "function" &&
    typeof Reflect.get(value, "meta") === "object"
  );
}
