/**
 * Applies a project's layers and modules to its config (decisions 0430 to 0435). `loadConfig` and `createApp` call
 * it, so `whippet dev`, `build` and `start` see the same final config. A config without `extends` and `modules`
 * comes back unchanged.
 */
import type { AnyElysia } from "elysia";
import { existsSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { WhippetConfig } from "../config";
import type { FileRoute } from "../router/sources";
import { mergeHead, type HeadOptions } from "../server/head-tags";
import {
  isModule,
  type ComponentsDir,
  type ModuleEntry,
  type ModuleHookName,
  type ModuleHooks,
  type ModuleHost,
  type ModulePlugin,
  type ModuleTemplate,
  type WhippetModule,
} from "./define";
import { BUILT_LAYERS_DIR, builtContributions, builtLayers, resolveLayers, type Layer } from "./layers";
import { isPlainObject, mergeConfig } from "./merge";

/** A file or folder a module named, as `whippet build` needs to copy it. */
export interface Contribution {
  readonly module: string;
  /** `dir` is a pages folder, `public` a static folder, `file` one page, route or middleware file. */
  readonly kind: "file" | "dir" | "public";
  readonly source: string;
}

/**
 * A part of a module that runs only on a server: a server route, middleware or an Elysia plugin. `whippet build
 * --static` lists them (decision 0920): a module's files can live anywhere, so their paths do not say it.
 */
export interface ModuleServerPart {
  readonly module: string;
  readonly kind: "route" | "middleware" | "plugin";
  /** The URL path of a server route. */
  readonly path?: string;
  /** The absolute file of a server route or middleware. */
  readonly file?: string;
}

/** Everything the modules and layers of a project added, kept next to its final config. */
export interface ResolvedProject {
  readonly root: string;
  /** Layer folders, base first, the project's own folder last. */
  readonly layers: readonly string[];
  readonly plugins: readonly ModulePlugin[];
  readonly components: readonly ComponentsDir[];
  /** Files of modules given by path, which `whippet build` bundles. */
  readonly moduleFiles: readonly string[];
  /** Every file or folder a module handed over, in call order; `whippet build` copies them (decision 0437). */
  readonly contributions: readonly Contribution[];
  /** The server routes, middleware and plugins each module added, in call order (decision 0920). */
  readonly serverParts: readonly ModuleServerPart[];
  readonly hooks: ReadonlyMap<ModuleHookName, readonly ((value: never) => void | Promise<void>)[]>;
}

const projects = new WeakMap<object, ResolvedProject>();
const resolving = new WeakMap<object, Promise<WhippetConfig>>();
const byRoot = new Map<string, ResolvedProject>();
const configs = new Map<string, WhippetConfig>();

/** Conventional folders of a layer, by config key. */
const FOLDERS = {
  pages: "app/pages",
  api: "app/api",
  middleware: "app/middleware",
  public: "public",
} as const;
type FolderKey = keyof typeof FOLDERS;

function fail(key: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: ${key}: ${problem}. ${fix}.`);
}

/** A copy of `record` without `keys`. */
const without = (record: Readonly<Record<string, unknown>>, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.includes(key)));

const asList = (value: unknown): unknown[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

/** A layer's sources for a folder key: its own option, resolved against its folder, or the conventional folder. */
function folderSources(layer: Layer, key: FolderKey): unknown[] {
  const option = layer.config[key];
  if (option !== undefined) {
    return asList(option).map((source) => {
      if (typeof source === "string") return resolve(layer.root, source);
      if (isPlainObject(source) && typeof source.file === "string") {
        return { ...source, file: resolve(layer.root, source.file) };
      }
      return source;
    });
  }
  const dir = join(layer.root, FOLDERS[key]);
  return existsSync(dir) ? [dir] : [];
}

/** A layer's `modules`, with paths made absolute against the layer's folder. */
function layerModules(layer: Layer): ModuleEntry[] {
  return asList(layer.config.modules).map((entry): ModuleEntry => {
    const absolute = (path: string): string => {
      if (!path.startsWith(".") && !isAbsolute(path)) {
        fail(
          "modules",
          `"${path}" is not a file path`,
          "Import the module in whippet.config.ts and list it, like modules: [analytics()], or give a path starting with ./",
        );
      }
      return resolve(layer.root, path);
    };
    if (typeof entry === "string") return absolute(entry);
    if (Array.isArray(entry) && typeof entry[0] === "string" && isPlainObject(entry[1])) {
      return [absolute(entry[0]), entry[1]];
    }
    if (isModule(entry) || (isPlainObject(entry) && isModule(entry.module))) {
      // Checked just above to be a module, or a module with options.
      return entry as ModuleEntry;
    }
    return fail(
      "modules",
      `${layer.root}: an entry is not a module`,
      "List modules made with defineModule(), or paths to files that export one",
    );
  });
}

/** Merges the layers' configs, base first, with the folder keys turned into lists of sources. */
function mergeLayers(layers: readonly Layer[]): Record<string, unknown> {
  let merged: Record<string, unknown> = {};
  let head: HeadOptions | undefined;
  for (const [index, layer] of layers.entries()) {
    const layerHead = layer.config.head;
    // The secret and the request context are the project's own: a base layer may not set them.
    const own = index === layers.length - 1 ? [] : ["secret", "context"];
    merged = mergeConfig(merged, without(layer.config, ["extends", "modules", "root", "head", ...own]));
    // Head tags add up: a base layer's icon and the project's script both belong on every page.
    if (isPlainObject(layerHead)) head = mergeHead(head, layerHead);
  }
  for (const key of Object.keys(FOLDERS) as FolderKey[]) {
    const sources = layers.flatMap((layer) => folderSources(layer, key));
    if (sources.length > 0) merged[key] = sources;
    else Reflect.deleteProperty(merged, key);
  }
  if (head !== undefined) merged.head = head;
  merged.modules = layers.flatMap(layerModules);
  return merged;
}

interface Loaded {
  readonly module: WhippetModule<object>;
  readonly options: Readonly<Record<string, unknown>>;
  readonly file: string | null;
}

async function loadModule(entry: ModuleEntry): Promise<Loaded> {
  if (isModule(entry)) return { module: entry, options: {}, file: null };
  if (typeof entry === "string" || Array.isArray(entry)) {
    // `layerModules` made every path entry a string or a [path, options] pair.
    const [path, options] =
      typeof entry === "string" ? [entry, {}] : (entry as readonly [string, Record<string, unknown>]);
    // Looked up by hand: in a build's output `Bun.resolveSync` would answer with the bundle's namespace.
    const file = [path, `${path}.ts`, `${path}.js`, join(path, "index.ts")].find((candidate) => isFile(candidate));
    if (file === undefined) fail("modules", `${path} does not exist`, "Check the path in modules");
    const imported: unknown = await import(pathToFileURL(file).href);
    const module: unknown =
      typeof imported === "object" && imported !== null ? Reflect.get(imported, "default") : undefined;
    if (!isModule(module)) {
      fail("modules", `${file} does not default-export a module`, "Export default defineModule({ ... })");
    }
    return { module, options, file };
  }
  // Only a module with options is left.
  const use = entry as Exclude<ModuleEntry, string | WhippetModule<object> | readonly unknown[]>;
  return { module: use.module, options: { ...use.options }, file: null };
}

/** The modules in order, a later entry with the same name replacing an earlier one at the later place. */
function dedupe(loaded: readonly Loaded[]): Loaded[] {
  return loaded.filter(
    (item, index) => !loaded.slice(index + 1).some((later) => later.module.meta.name === item.module.meta.name),
  );
}

/**
 * Every key of a merged config comes from the project's config, a layer's or a module's patch, each typed by
 * `defineConfig` or `extendConfig` where it was written; the plugin checks the values at startup.
 */
const asConfig = (record: Record<string, unknown>): WhippetConfig => record as unknown as WhippetConfig;

const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() === true;

const devMode = (): boolean => Bun.env.NODE_ENV === "development";

async function writeGenerated(root: string, templates: readonly ModuleTemplate[], types: readonly string[]) {
  const base = join(root, ".whippet");
  for (const template of templates) {
    const contents = typeof template.contents === "string" ? template.contents : await template.contents();
    const target = join(base, template.filename);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
  if (types.length > 0) {
    await mkdir(base, { recursive: true });
    const header = "// Generated from the modules of whippet.config.ts; do not edit.\nexport {};\n";
    await writeFile(join(base, "modules.d.ts"), `${header}\n${types.join("\n\n")}\n`);
  }
}

/** Writes `.whippet/layers.json` (absolute layer folders) for `whippet dev`'s watcher and `whippet check`. */
async function writeLayerList(root: string, layers: readonly string[]): Promise<void> {
  await mkdir(join(root, ".whippet"), { recursive: true });
  await writeFile(join(root, ".whippet", "layers.json"), `${JSON.stringify({ layers }, null, 2)}\n`);
}

function checkTemplateName(filename: string): void {
  const parts = filename.split(/[\\/]/);
  if (isAbsolute(filename) || filename === "" || parts.includes("..")) {
    fail("modules", `addTemplate: "${filename}" is not a path inside .whippet/`, 'Give a relative name like "x/y.ts"');
  }
}

async function apply(raw: WhippetConfig, root: string): Promise<WhippetConfig> {
  // The project's folders are relative to its config `root`, as in createApp (decision 0114).
  const rawRecord: Record<string, unknown> = { ...raw };
  const own: Layer = { root: resolve(root, typeof raw.root === "string" ? raw.root : "."), config: rawRecord };
  const layers = [...(await resolveLayers(root, rawRecord)), own];
  let config: Record<string, unknown> = { ...raw, ...mergeLayers(layers) };
  const added: Record<FolderKey, unknown[]> = { pages: [], api: [], middleware: [], public: [] };
  const plugins: ModulePlugin[] = [];
  const components: ComponentsDir[] = layers
    .map((layer) => join(layer.root, "app", "components"))
    .filter((dir) => existsSync(dir))
    .map((dir) => ({ dir }));
  const templates: ModuleTemplate[] = [];
  const types: string[] = [];
  const hooks = new Map<ModuleHookName, ((value: never) => void | Promise<void>)[]>();
  const loaded = dedupe(await Promise.all(asList(config.modules).map((entry) => loadModule(entry as ModuleEntry))));
  const contributions: Contribution[] = [];
  const serverParts: ModuleServerPart[] = [];
  // In a build's output, module code is bundled and `import.meta.dir` points at the bundle, so the files a module
  // names are taken from the build's manifest, in the order the module named them at build time (decision 0437).
  const recorded = builtContributions(own.root);
  const take = (module: string, kind: Contribution["kind"], path: string): string => {
    if (recorded !== null) {
      const index = recorded.findIndex((entry) => entry.module === module);
      const entry = recorded[index];
      if (entry === undefined) {
        fail("modules", `${module} named a file the build did not record`, "Run whippet build again");
      }
      recorded.splice(index, 1);
      return join(own.root, entry.key);
    }
    const source = resolve(own.root, path);
    contributions.push({ module, kind, source });
    return source;
  };

  for (const { module: mod, options: inline } of loaded) {
    const name = mod.meta.name;
    const abs = (path: string, kind: Contribution["kind"] = "file"): string => take(name, kind, path);
    const host: ModuleHost = {
      root: own.root,
      dev: devMode(),
      layers: layers.map((layer) => layer.root),
      // Read-only by contract; modules change the config through extendConfig.
      get config() {
        return asConfig(config);
      },
      extendConfig(patch) {
        config = typeof patch === "function" ? { ...patch(asConfig(config)) } : mergeConfig({ ...patch }, config);
      },
      addPagesDir: (dir) => void added.pages.push(abs(dir, "dir")),
      addPage: (page: FileRoute) => void added.pages.push({ path: page.path, file: abs(page.file) }),
      addApiRoute(route: FileRoute) {
        const file = abs(route.file);
        added.api.push({ path: route.path, file });
        serverParts.push({ module: name, kind: "route", path: route.path, file });
      },
      addMiddleware(file) {
        const path = abs(file);
        added.middleware.push(path);
        serverParts.push({ module: name, kind: "middleware", file: path });
      },
      addPublicDir: (dir) => void added.public.push(abs(dir, "public")),
      addPlugin(plugin) {
        plugins.push(plugin);
        serverParts.push({ module: name, kind: "plugin" });
      },
      addHead(head) {
        config = { ...config, head: mergeHead(config.head as HeadOptions | undefined, head) };
      },
      addComponentsDir: (dir, options) =>
        void components.push({
          dir: resolve(own.root, dir),
          ...(options?.prefix === undefined ? {} : { prefix: options.prefix }),
        }),
      addTemplate(template) {
        checkTemplateName(template.filename);
        templates.push(template);
        return join(own.root, ".whippet", template.filename);
      },
      addTypes: (declarations) => void types.push(`// ${name}\n${declarations}`),
      hook(hookName, fn) {
        const list = hooks.get(hookName) ?? [];
        list.push(fn);
        hooks.set(hookName, list);
      },
    };
    const fromKey = mod.meta.configKey === undefined ? undefined : config[mod.meta.configKey];
    const given = mod.defaults;
    // `Partial<object>` is `{}`, which a function also fits, so the function form is named explicitly.
    const defaults: object =
      typeof given === "function" ? (given as (whippet: ModuleHost) => object)(host) : (given ?? {});
    let options: object = mergeConfig(defaults, isPlainObject(fromKey) ? fromKey : {});
    options = mergeConfig(options, inline);
    try {
      await mod.setup(options, host);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`whippet: modules: ${name}: setup failed: ${message}. Fix the module's options, or remove it.`, {
        cause: error,
      });
    }
  }

  // Module folders go under the layers' (lowest priority); module middleware runs first.
  for (const key of Object.keys(FOLDERS) as FolderKey[]) {
    const sources = [...added[key], ...asList(config[key])];
    if (sources.length > 0) config[key] = sources;
  }
  const final = asConfig(without(config, ["modules", "extends"]));
  const project: ResolvedProject = {
    root: own.root,
    layers: layers.map((layer) => layer.root),
    plugins,
    components,
    moduleFiles: loaded.flatMap((item) => (item.file === null ? [] : [item.file])),
    contributions,
    serverParts,
    hooks,
  };
  projects.set(final, project);
  byRoot.set(resolve(root), project);
  configs.set(resolve(root), final);
  await callHooks(final, "modules:done", final);
  await writeGenerated(own.root, templates, types);
  if (builtLayers(own.root) === null) await writeLayerList(own.root, project.layers);
  return final;
}

/**
 * Applies the layers (`extends`) and `modules` of a config. The result has neither key; its `pages`, `api`,
 * `middleware` and `public` are lists of absolute sources, and the modules' plugins and hooks are kept for
 * {@link applyModulePlugins} and {@link callHooks}. Resolving the same config object again returns the same
 * result without running the modules twice.
 *
 * @example
 * ```ts
 * const config = await resolveProject(await import("./whippet.config.ts").then((m) => m.default), "/repo/site");
 * ```
 */
export function resolveProject(config: WhippetConfig, root: string): Promise<WhippetConfig> {
  if (projects.has(config)) return Promise.resolve(config);
  const hasExtends = asList(Reflect.get(config, "extends")).length > 0;
  const hasModules = asList(Reflect.get(config, "modules")).length > 0;
  if (!hasExtends && !hasModules && builtLayers(resolve(root)) === null) return Promise.resolve(config);
  const pending = resolving.get(config) ?? apply(config, root);
  resolving.set(config, pending);
  return pending;
}

/**
 * {@link resolveProject} for a config file's default export of unknown shape: anything but a plain object comes
 * back as it is, for the caller to report.
 *
 * @example
 * ```ts
 * const config = await resolvedConfig(module.default, root);
 * ```
 */
export function resolvedConfig(config: unknown, root: string): Promise<unknown> {
  // A plain object is what defineConfig returns; the plugin checks its values when the app starts.
  return isPlainObject(config) ? resolveProject(asConfig(config), root) : Promise.resolve(config);
}

/**
 * What the modules and layers of a resolved config added, or `null` for a config without them.
 *
 * @example
 * ```ts
 * projectOf(config)?.layers; // ["/repo/base", "/repo/site"]
 * ```
 */
export function projectOf(config: unknown): ResolvedProject | null {
  return typeof config === "object" && config !== null ? (projects.get(config) ?? null) : null;
}

/**
 * `config` with `overrides` merged over it, still carrying the project `loadConfig` resolved for `config`: its
 * modules' plugins and hooks. A plain spread would drop them, since the project is found by the config object
 * (decision 0914).
 *
 * @example
 * ```ts
 * const config = withOverrides(await loadConfig(root), { navigation: false });
 * ```
 */
export function withOverrides<Config extends object>(config: Config, overrides: Partial<Config> | undefined): Config {
  if (overrides === undefined) return config;
  const merged = { ...config, ...overrides };
  const project = projects.get(config);
  if (project !== undefined) projects.set(merged, project);
  return merged;
}

/**
 * The last project resolved for a folder in this process, or `null`. Build steps that only know the folder use it.
 *
 * @example
 * ```ts
 * projectAt("/repo/site")?.moduleFiles;
 * ```
 */
export function projectAt(root: string): ResolvedProject | null {
  return byRoot.get(resolve(root)) ?? null;
}

/**
 * The final config of the last project resolved for a folder in this process, or `null`. `whippet build` uses it
 * to call hooks after reading the settings.
 *
 * @example
 * ```ts
 * await callHooks(projectConfigAt(root), "build:before", { root, outdir });
 * ```
 */
export function projectConfigAt(root: string): WhippetConfig | null {
  return configs.get(resolve(root)) ?? null;
}

/**
 * Calls the hooks registered under `name`, in module order, and waits for each.
 *
 * @example
 * ```ts
 * await callHooks(config, "build:before", { root, outdir });
 * ```
 */
export async function callHooks<Name extends ModuleHookName>(
  config: unknown,
  name: Name,
  value: Parameters<ModuleHooks[Name]>[0],
): Promise<void> {
  for (const fn of projectOf(config)?.hooks.get(name) ?? []) {
    // Registered through `hook(name, fn)`, whose type ties `fn` to `name`.
    await (fn as (value: Parameters<ModuleHooks[Name]>[0]) => void | Promise<void>)(value);
  }
}

/**
 * Applies the modules' plugins to the app, in module order, then calls the `app:created` hooks.
 *
 * @example
 * ```ts
 * const app = await applyModulePlugins(config, new Elysia().use(whippet(config)));
 * ```
 */
export async function applyModulePlugins<App extends AnyElysia>(config: unknown, app: App): Promise<App> {
  let current: AnyElysia = app;
  for (const plugin of projectOf(config)?.plugins ?? []) {
    current = typeof plugin === "function" ? await plugin(current) : current.use(plugin);
  }
  await callHooks(config, "app:created", current);
  // Plugins return the app they were given, with routes added; its type is the caller's.
  return current as App;
}

/**
 * The `app/server.ts` of the highest layer that has one, or `null`. The project's own file is looked up first by
 * the caller; layers only fill in when it has none (decision 0433).
 *
 * @example
 * ```ts
 * const entry = serverEntry(root) ?? layerServerEntry(config);
 * ```
 */
export function layerServerEntry(config: unknown): string | null {
  const layers = projectOf(config)?.layers ?? [];
  for (const layer of [...layers].reverse()) {
    const file = join(layer, "app", "server.ts");
    if (existsSync(file)) return file;
  }
  return null;
}

/**
 * The path a layer's file has in the project at `root`, `.whippet/layers/<n>/...`, as the `.whip` loader names
 * it for component ids; `null` when `root` has no layers resolved in this process or the file is in none of them.
 *
 * @example
 * ```ts
 * layerProjectPath("/repo/base/app/pages/about.whip", "/repo/site"); // ".whippet/layers/0/app/pages/about.whip"
 * ```
 */
export function layerProjectPath(file: string, root: string): string | null {
  const project = projectAt(root);
  return project === null ? null : builtPath(project, resolve(file));
}

/**
 * The project-relative path of a file in the output of `whippet build`: the same path for the project's files,
 * `.whippet/layers/<n>/...` for files of the n-th layer, or `null` for a file outside both.
 *
 * @example
 * ```ts
 * builtPath(project, "/repo/base/app/pages/about.whip"); // ".whippet/layers/0/app/pages/about.whip"
 * ```
 */
export function builtPath(project: ResolvedProject, file: string): string | null {
  const posix = (path: string): string => path.split(sep).join("/");
  const inside = (dir: string): boolean => file === dir || file.startsWith(dir + sep);
  const candidates: (readonly [string, number | null])[] = [
    [project.root, null],
    ...project.layers.slice(0, -1).map((dir, index) => [dir, index] as const),
  ];
  // Deepest first, so a layer inside the project's folder (or another layer's) is found as itself.
  candidates.sort(([a], [b]) => b.length - a.length);
  for (const [dir, index] of candidates) {
    if (!inside(dir)) continue;
    const path = posix(relative(dir, file));
    return index === null ? path : `${BUILT_LAYERS_DIR}/${String(index)}/${path}`;
  }
  return null;
}
