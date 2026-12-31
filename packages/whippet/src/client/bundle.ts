/**
 * The pages' client bundles (decision 0271). The Bun plugin records each component's compiled client module
 * (`compile(...).client`, decision 0260); a page that can show a client component gets one content-hashed script
 * with the modules of every component reachable from its layouts and itself. The script imports `register` from
 * the runtime by URL, so the runtime stays one cached file shared by every page.
 *
 * From source the bundle is made in memory the first time a page needs it. `whippet build` writes every page's
 * bundle and a manifest under `_whippet/client/`, which a production server reads. This module runs on the
 * server and is never part of the runtime bundle.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { scanConfiguredPages } from "../router/scan";
import type { StyleGraph } from "../styles/loader";
import type { StyleConfig } from "../styles/extract";
import { asset, contentHash } from "./asset";

/**
 * One component's compiled client module.
 *
 * @example
 * ```ts
 * const source: ClientSource = { id: "app/components/Cart", file: "/repo/app/components/Cart.whip", code };
 * ```
 */
export interface ClientSource {
  /** The component id, which `data-w-client` names. */
  readonly id: string;
  /** The `.whip` file; the module's own imports (stores) resolve from its folder. */
  readonly file: string;
  /** The module's source. */
  readonly code: string;
}

/**
 * Client modules by component id.
 *
 * @example
 * ```ts
 * const sources: ClientSources = new Map();
 * sources.size; // one entry per component with browser code
 * ```
 */
export type ClientSources = Map<string, ClientSource>;

const REGISTRY = Symbol.for("whippet.clientSources");

/**
 * The client modules the `.whip` loader compiled in this process. Kept on `globalThis`, so the loader and the
 * Elysia plugin share it even when two copies of this module are loaded.
 *
 * @example
 * ```ts
 * clientSources().set(source.id, source);
 * ```
 */
export function clientSources(): ClientSources {
  const known: unknown = Reflect.get(globalThis, REGISTRY);
  if (known instanceof Map) {
    // Only this function ever stores a value under the symbol.
    return known as ClientSources;
  }
  const created: ClientSources = new Map();
  Reflect.set(globalThis, REGISTRY, created);
  return created;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

/**
 * The ids of every compiled component reachable from `roots` (a page's layouts and the page) through their
 * imports, the same graph the page styles follow (decision 0152).
 *
 * @example
 * ```ts
 * reachableIds([Layout, Page]); // Set { "app/pages/_layout", "app/pages/index", "app/components/Cart" }
 * ```
 */
export function reachableIds(roots: readonly unknown[]): Set<string> {
  const ids = new Set<string>();
  const visited = new Set<unknown>();
  const visit = (value: unknown): void => {
    if (!isObject(value) || visited.has(value)) return;
    visited.add(value);
    const id: unknown = Reflect.get(value, "id");
    if (typeof id === "string") ids.add(id);
    const styles: unknown = Reflect.get(value, "styles");
    const uses: unknown = isObject(styles) ? Reflect.get(styles, "uses") : undefined;
    if (typeof uses !== "function") return;
    const used: unknown = Reflect.apply(uses, styles, []);
    if (Array.isArray(used)) for (const item of used) visit(item);
  };
  for (const root of roots) visit(root);
  return ids;
}

const ENTRY = "whippet:client-entry";
/** The animator, which client modules of components with a transition import (decision 0352). */
const ANIMATOR = join(import.meta.dir, "animate", "index.ts");
/** Helpers of client-rendered blocks and `fetch` lines, which their modules import (decision 0505). */
const FETCH = join(import.meta.dir, "fetch.ts");
/** The block helpers and their pieces (decision 0682): `whippet:template`, `whippet:template-tag`, ... */
const TEMPLATE = /^whippet:(template(?:-tag|-spread)?)$/;
/** The URL checks, without extension. */
const URL_CHECKS = join(import.meta.dir, "..", "server", "url");
const RUNTIME = "whippet:runtime";
const MODULE = "whippet-client";
const CORE = "whippet-core";

/**
 * Resolves what compiled client modules import: the runtime by URL (`runtimeImport`, kept external), the animator,
 * the block helpers and their pieces, and the `fetch` helpers. The URL checks, which the block helpers use, come
 * from the runtime too: it holds them and exports every one, so a page never downloads them twice (decision 0682).
 *
 * @example
 * ```ts
 * await Bun.build({ entrypoints, plugins: [{ name: "pages", setup: (build) => resolvePageModules(build, url) }] });
 * ```
 */
export function resolvePageModules(build: Bun.PluginBuilder, runtimeImport: string): void {
  build.onResolve({ filter: /^whippet:runtime$/ }, () => ({ path: runtimeImport, external: true }));
  build.onResolve({ filter: /^whippet:animate$/ }, () => ({ path: ANIMATOR }));
  build.onResolve({ filter: TEMPLATE }, (args) => ({
    path: join(import.meta.dir, `${args.path.slice("whippet:".length)}.ts`),
  }));
  build.onResolve({ filter: /^whippet:fetch$/ }, () => ({ path: FETCH }));
  build.onResolve({ filter: /(?:^|\/)url$/ }, (args) =>
    resolve(dirname(args.importer), args.path) === URL_CHECKS ? { path: "url", namespace: CORE } : undefined,
  );
  build.onLoad({ filter: /.*/, namespace: CORE }, async () => {
    const names = Object.keys(await import("../server/url"));
    return { contents: `export { ${names.join(", ")} } from ${JSON.stringify(RUNTIME)};`, loader: "js" };
  });
}

/**
 * Bundles client modules into one minified browser script that registers them with the runtime, imported from
 * `runtimeImport` (a URL relative to the bundle, `../runtime/<hash>.js`).
 *
 * @example
 * ```ts
 * const code = await bundleClient([cart], "../runtime/3f9a0c1d2e4b5a6c.js");
 * ```
 */
export async function bundleClient(sources: readonly ClientSource[], runtimeImport: string): Promise<string> {
  const entry = [
    `import { register } from ${JSON.stringify(RUNTIME)};`,
    ...sources.map((_, i) => `import m${String(i)} from "${MODULE}:${String(i)}";`),
    `register({ ${sources.map((source, i) => `${JSON.stringify(source.id)}: m${String(i)}`).join(", ")} });`,
  ].join("\n");
  const result = await Bun.build({
    entrypoints: [ENTRY],
    target: "browser",
    format: "esm",
    minify: true,
    throw: false,
    plugins: [
      {
        name: "whippet-client",
        setup(build) {
          build.onResolve({ filter: /^whippet:client-entry$/ }, () => ({ path: "entry", namespace: MODULE }));
          resolvePageModules(build, runtimeImport);
          build.onResolve({ filter: /^whippet-client:\d+$/ }, (args) => ({
            path: args.path.slice(MODULE.length + 1),
            namespace: MODULE,
          }));
          build.onLoad({ filter: /.*/, namespace: MODULE }, (args) => {
            if (args.path === "entry") return { contents: entry, loader: "js" };
            const source = sources[Number(args.path)];
            if (source === undefined) throw new Error(`whippet: no client module ${args.path}.`);
            // Compiled code may carry TypeScript types (decision 0020); Bun strips them.
            return { contents: source.code, loader: "ts", resolveDir: dirname(source.file) };
          });
        },
      },
    ],
  });
  const output = result.outputs.find((item) => item.kind === "entry-point");
  if (!result.success || output === undefined) {
    const reasons = result.logs.map((log) => log.message).join("\n");
    throw new Error(
      `whippet: could not bundle the client modules of ${sources.map((s) => s.id).join(", ")}.\n${reasons}`,
    );
  }
  return output.text();
}

/** The import of the runtime from a client bundle: both live under the plugin's `path`. */
const runtimeImportOf = (runtimeUrl: string): string =>
  `../runtime/${runtimeUrl.slice(runtimeUrl.lastIndexOf("/") + 1)}`;

/** The folder of client bundles inside a build output, and the URL folder under the plugin's `path`. */
export const CLIENT_DIR = "_whippet/client";

/**
 * What `whippet build` writes in `_whippet/client/manifest.json`: the ids that have client modules, the bundle
 * of each set of ids a page reaches (sorted, one per line), and a bundle of every module for other pages.
 *
 * @example
 * ```ts
 * const manifest: ClientManifest = { modules: ["app/Cart"], bundles: { "app/Cart": "3f9a0c1d2e4b5a6c.js" }, all: "3f9a0c1d2e4b5a6c.js" };
 * ```
 */
export interface ClientManifest {
  readonly modules: readonly string[];
  readonly bundles: Readonly<Record<string, string>>;
  readonly all: string;
}

const FILE = /^[a-f0-9]{16}\.js$/;

async function readClientManifest(root: string): Promise<ClientManifest | null> {
  const file = Bun.file(join(root, CLIENT_DIR, "manifest.json"));
  if (!(await file.exists())) return null;
  const data: unknown = await file.json();
  if (!isObject(data)) return null;
  const modules: unknown = Reflect.get(data, "modules");
  const bundles: unknown = Reflect.get(data, "bundles");
  const all: unknown = Reflect.get(data, "all");
  if (!Array.isArray(modules) || !isObject(bundles) || typeof all !== "string" || !FILE.test(all)) return null;
  return {
    modules: modules.filter((id) => typeof id === "string"),
    bundles: Object.fromEntries(
      Object.entries(bundles).filter((entry): entry is [string, string] => {
        const name: unknown = entry[1];
        return typeof name === "string" && FILE.test(name);
      }),
    ),
    all,
  };
}

/**
 * Options of {@link createClientAsset}.
 *
 * @example
 * ```ts
 * const options: ClientAssetOptions = { root, production: false, path: "/_whippet", runtime: asset.url };
 * ```
 */
export interface ClientAssetOptions {
  /** The plugin's root: a build output keeps the bundles in `<root>/_whippet/client/`. */
  readonly root: string;
  /** Use the build's bundles when the output has them, instead of bundling from source. */
  readonly production: boolean;
  /** The plugin's `path`; bundles are served at `<path>/client/<hash>.js`. */
  readonly path: string;
  /** The runtime script's URL, which every bundle imports. */
  readonly runtime: () => Promise<string>;
  /** Where the loader recorded the client modules; defaults to {@link clientSources}. */
  readonly sources?: ClientSources;
}

/** The client bundles of one plugin: the tag a page links and the handler that serves them. */
export interface ClientAsset {
  /** `<script type="module" src="…">` for a page with these roots, or `""` when none reaches a client module. */
  readonly script: (roots: readonly unknown[]) => Promise<string>;
  /** Answers `GET <path>/client/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

/**
 * Creates the client bundles of a plugin. Nothing is bundled until a page needs it.
 *
 * @example
 * ```ts
 * const client = createClientAsset({ root, production: false, path: "/_whippet", runtime: runtime.url });
 * const tag = await client.script([Layout, Page]);
 * ```
 */
export function createClientAsset(options: ClientAssetOptions): ClientAsset {
  const prefix = `${options.path}/client/`;
  const manifest = options.production ? readClientManifest(options.root) : Promise.resolve(null);
  const sources = options.sources ?? clientSources();
  /** Bundles made from source, by the ids and code they hold. */
  const built = new Map<string, Promise<string>>();
  /** Bundles made from source, by file name. */
  const served = new Map<string, string>();
  const tag = (name: string) => `<script type="module" src="${prefix}${name}"></script>`;

  return {
    async script(roots) {
      const reached = [...reachableIds(roots)].sort();
      const fromBuild = await manifest;
      if (fromBuild !== null) {
        const ids = reached.filter((id) => fromBuild.modules.includes(id));
        return ids.length === 0 ? "" : tag(fromBuild.bundles[ids.join("\n")] ?? fromBuild.all);
      }
      const picked = reached.flatMap((id) => {
        const source = sources.get(id);
        return source === undefined ? [] : [source];
      });
      if (picked.length === 0) return "";
      // The code is part of the key, so a template changed under `bun --hot` gets a new bundle.
      const key = picked.map((source) => `${source.id}:${contentHash(source.code)}`).join("\n");
      let name = built.get(key);
      if (name === undefined) {
        const making = (async () => {
          const code = await bundleClient(picked, runtimeImportOf(await options.runtime()));
          const file = `${contentHash(code)}.js`;
          served.set(file, code);
          return file;
        })();
        // A failed bundle is tried again on the next page, after the error reached the developer.
        making.catch(() => built.delete(key));
        built.set(key, making);
        name = making;
      }
      return tag(await name);
    },
    async serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(prefix)) return null;
      const name = pathname.slice(prefix.length);
      if (!FILE.test(name)) return null;
      const code = served.get(name);
      if (code !== undefined) return asset(request, code, "text/javascript; charset=utf-8");
      if ((await manifest) === null) return null;
      const file = Bun.file(join(options.root, CLIENT_DIR, name));
      if (!(await file.exists())) return null;
      return asset(request, await file.text(), "text/javascript; charset=utf-8");
    },
  };
}

/**
 * Options of {@link extractClient}.
 *
 * @example
 * ```ts
 * const options: ExtractClientOptions = { root, outdir: stage, graph, sources, config, runtime };
 * ```
 */
export interface ExtractClientOptions {
  /** The project folder. */
  readonly root: string;
  /** Where the build output is being written; it mirrors `root`. */
  readonly outdir: string;
  /** What `whippetPlugin({ styles })` recorded: every template's imports, by absolute path. */
  readonly graph: StyleGraph;
  /** What `whippetPlugin({ clients })` recorded. */
  readonly sources: ClientSources;
  /** The project's config, for `root` and `pages`. */
  readonly config: StyleConfig;
  /** The runtime bundle the build wrote, which every client bundle imports by its hash. */
  readonly runtime: string;
  /** Makes one bundle; defaults to {@link bundleClient} (`Bun.build`), `vite build` with `vite` on (decision 0476). */
  readonly bundle?: (sources: readonly ClientSource[], runtimeImport: string) => Promise<string>;
}

/**
 * Writes the client bundle of every page (its layouts, the page and all they import), one bundle of every module
 * for pages rendered by hand-written routes, and the manifest. Returns how many bundles were written.
 *
 * @example
 * ```ts
 * const count = await extractClient({ root, outdir: stage, graph, sources, config, runtime });
 * ```
 */
export async function extractClient(options: ExtractClientOptions): Promise<number> {
  const { graph, sources } = options;
  if (sources.size === 0) return 0;
  const pluginRoot = resolve(options.root, options.config.root ?? ".");
  const runtimeImport = `../runtime/${contentHash(options.runtime)}.js`;
  const byPath = new Map([...graph].map(([path, record]) => [resolve(path), record]));
  const files = new Map<string, string>();
  const write = async (picked: readonly ClientSource[]): Promise<string> => {
    const code = await (options.bundle ?? bundleClient)(picked, runtimeImport);
    const name = `${contentHash(code)}.js`;
    files.set(name, code);
    return name;
  };
  const ordered = [...sources.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const all = await write(ordered);
  const bundles: Record<string, string> = {};
  // Every pages folder of the config, layers and modules included (decision 0433).
  const table = scanConfiguredPages(options.config, pluginRoot);
  if (table !== null) {
    for (const entry of [...table.pages, ...table.notFound.values(), ...table.errors.values()]) {
      const reached = new Set<string>();
      const visit = (file: string): void => {
        if (reached.has(file)) return;
        reached.add(file);
        for (const used of byPath.get(file)?.uses ?? []) visit(resolve(used));
      };
      for (const file of [...entry.layouts, entry.file]) visit(resolve(file));
      const picked = ordered.filter((source) => reached.has(resolve(source.file)));
      const key = picked.map((source) => source.id).join("\n");
      if (picked.length > 0 && !(key in bundles)) bundles[key] = await write(picked);
    }
  }
  const dir = join(options.outdir, relative(options.root, pluginRoot), CLIENT_DIR);
  await mkdir(dir, { recursive: true });
  for (const [name, code] of files) await writeFile(join(dir, name), code);
  const manifest: ClientManifest = { modules: ordered.map((source) => source.id), bundles, all };
  await writeFile(join(dir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return files.size;
}
