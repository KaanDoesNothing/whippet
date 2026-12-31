/**
 * The Vite plugin (decisions 0470 to 0473): `.whip` and `.md` files compile with the same pure compiler and the same
 * loader steps as under Bun (`compile-file.ts`), so a template gives the same module in both tools. The server
 * module goes to Vite's SSR environment; the component's client module is served as `<file>.whip?whippet-client`
 * and registered with the browser runtime by the virtual module `virtual:whippet/client`.
 *
 * Nothing here imports Vite at runtime, only its types: the plugin is a plain object.
 */
import { readFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import manifest from "../../package.json";
import { projectPath } from "../bun";
import { compileMarkdownFile, compileTemplateFile } from "../compile-file";
import { formatDiagnostic } from "../compiler/codeframe";
import { readSettings, type ProjectSettings } from "../settings";
import { compileStylesheet } from "../styles/compile";
import { viteCompileError } from "./errors";

/**
 * Options of the Vite {@link whippetPlugin}.
 *
 * @example
 * ```ts
 * const options: WhippetViteOptions = { root: "src", client: ["/src/**\/*.whip"] };
 * ```
 */
export interface WhippetViteOptions {
  /** Folder that component ids are relative to, relative to Vite's root. Defaults to Vite's root. */
  readonly root?: string;
  /** Development output: readable code and source comments. Defaults to `true` in `vite` (serve), `false` in a build. */
  readonly dev?: boolean;
  /**
   * Glob patterns, from Vite's root, of the templates whose client code `virtual:whippet/client` registers.
   * Defaults to every `.whip` file outside `node_modules`.
   */
  readonly client?: readonly string[];
  /** The Markdown and content settings; by default read from `whippet.config.ts` in `root`, if there is one. */
  readonly settings?: ProjectSettings;
  /**
   * Reload the page when a template, or a stylesheet a template imports, changes. Defaults to `true`; `whippet dev`
   * turns it off because it reloads the page itself once the app has restarted.
   */
  readonly reload?: boolean;
}

/**
 * The module id the browser entry imports to start Whippet's client code.
 *
 * @example
 * ```ts
 * // app/client.ts, the browser entry
 * import "virtual:whippet/client"; // CLIENT_MODULE
 * ```
 */
export const CLIENT_MODULE = "virtual:whippet/client";
const CLIENT_ID = "\0whippet-client.js";
/** The query of a template's client module. */
export const CLIENT_QUERY = "whippet-client";
const STYLESHEET_PREFIX = "\0whippet-stylesheet:";
// The id ends in `.js`, so Vite's own CSS handling never treats the generated module as a stylesheet.
const STYLESHEET_SUFFIX = ".js";

const TEMPLATE = /\.(?:whip|md)$/;
/** Every entry point of `whippet-lang`, from its package exports. */
const WHIPPET_ENTRIES = Object.keys(manifest.exports).map((key) =>
  key === "." ? "whippet-lang" : `whippet-lang/${key.slice(2)}`,
);
const BROWSER_RUNTIME = fileURLToPath(new URL("../client/index.ts", import.meta.url));
const ANIMATOR = fileURLToPath(new URL("../client/animate/index.ts", import.meta.url));
const FETCH = fileURLToPath(new URL("../client/fetch.ts", import.meta.url));

const posix = (path: string): string => path.split(sep).join("/");
const withoutQuery = (id: string): string => id.replace(/\?.*$/, "");
const hasQuery = (id: string, query: string): boolean => new RegExp(`[?&]${query}(?:&|$)`).test(id);

// Compiled code is TypeScript (decision 0020). Bun strips the types exactly as the Bun loader's `loader: "ts"`
// does, so both tools run the same JavaScript; Vite itself runs under `bun --bun vite`.
const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });
const stripTypes = (code: string): string => transpiler.transformSync(code);

/**
 * The source of `virtual:whippet/client`: the browser runtime, and every template's client module registered
 * under its component id. Templates without client code export `null` and are skipped.
 *
 * @example
 * ```ts
 * clientEntrySource(["/**\/*.whip", "!**\/node_modules/**"], "");
 * ```
 */
export function clientEntrySource(patterns: readonly string[], prefix: string): string {
  return `import { register } from ${JSON.stringify(posix(BROWSER_RUNTIME))};
const modules = import.meta.glob(${JSON.stringify(patterns)}, { query: ${JSON.stringify(`?${CLIENT_QUERY}`)}, import: "default", eager: true });
const defined = {};
for (const [path, module] of Object.entries(modules)) {
  if (module) defined[${JSON.stringify(prefix)} + path.slice(1).replace(/\\.whip$/, "")] = module;
}
register(defined);
`;
}

/**
 * Creates the Vite plugin for `.whip` and `.md` files. Add it to `plugins` in `vite.config.ts`, import
 * `virtual:whippet/client` from the browser entry, and import templates from server code loaded through Vite.
 *
 * @example
 * ```ts
 * // vite.config.ts
 * import { defineConfig } from "vite";
 * import { whippetPlugin } from "whippet-lang/vite";
 *
 * export default defineConfig({ plugins: [whippetPlugin()] });
 * ```
 */
export function whippetPlugin(options: WhippetViteOptions = {}): Plugin {
  let root = process.cwd();
  let viteRoot = root;
  let dev = true;
  let settings: Promise<ProjectSettings> | null = null;
  const projectSettings = (): Promise<ProjectSettings> => {
    settings ??= options.settings === undefined ? readSettings(root) : Promise.resolve(options.settings);
    return settings;
  };
  /** Stylesheets imported from templates, which reload the page when they change. */
  const stylesheets = new Set<string>();

  return {
    name: "whippet",
    enforce: "pre",
    config() {
      // On the server Whippet's own modules run in Bun as they are: they import `bun` and ship TypeScript, which
      // Vite only externalizes when named exactly. So templates and the app share one runtime (decision 0471).
      return { ssr: { external: [...WHIPPET_ENTRIES] }, optimizeDeps: { exclude: [...WHIPPET_ENTRIES] } };
    },
    configResolved(config) {
      viteRoot = config.root;
      root = resolve(config.root, options.root ?? ".");
      dev = options.dev ?? config.command === "serve";
    },
    resolveId: {
      filter: {
        id: /^(?:virtual:whippet\/client|whippet:(?:animate|template(?:-tag|-spread)?|fetch)|whippet-lang(?:\/[a-z]+)?)$|\.(?:css|scss|sass|less)$/i,
      },
      async handler(source, importer) {
        if (source === CLIENT_MODULE) return CLIENT_ID;
        if (source === "whippet:animate") return ANIMATOR;
        // The block helpers and their pieces (decision 0682): `whippet:template-tag` is `client/template-tag.ts`.
        if (source.startsWith("whippet:template")) {
          return fileURLToPath(new URL(`../client/${source.slice("whippet:".length)}.ts`, import.meta.url));
        }
        if (source === "whippet:fetch") return FETCH;
        if (WHIPPET_ENTRIES.includes(source)) {
          // The server bundle of `vite build --ssr` imports Whippet at runtime too, as in development.
          const server = this.environment.config.consumer === "server" && this.environment.mode === "build";
          return server ? { id: source, external: true } : null;
        }
        const from = importer === undefined ? null : withoutQuery(importer);
        if (from === null || !TEMPLATE.test(from)) return null;
        const found = await this.resolve(source, importer, { skipSelf: true });
        if (found === null) return null;
        const path = withoutQuery(found.id);
        stylesheets.add(resolve(path));
        return `${STYLESHEET_PREFIX}${path}${STYLESHEET_SUFFIX}`;
      },
    },
    load: {
      filter: { id: /\.(?:whip|md)(?:\?.*)?$|^\0whippet-/ },
      async handler(id) {
        if (id === CLIENT_ID) {
          const prefix = posix(relative(root, viteRoot));
          const patterns = options.client ?? ["/**/*.whip", "!**/node_modules/**"];
          return clientEntrySource(patterns, prefix === "" ? "" : `${prefix}/`);
        }
        if (id.startsWith(STYLESHEET_PREFIX)) {
          const path = id.slice(STYLESHEET_PREFIX.length, -STYLESHEET_SUFFIX.length);
          this.addWatchFile(path);
          const css = await compileStylesheet(path, root);
          const name = posix(relative(root, path));
          return `import { stylesheet } from "whippet-lang/runtime";\nexport default stylesheet(${JSON.stringify(name)}, ${JSON.stringify(css)});\n`;
        }
        const path = withoutQuery(id);
        if (!TEMPLATE.test(path)) return null;
        const written = await readFile(path, "utf8");
        const filename = projectPath(path, root);
        const compileOptions = { root, filename, dev, settings: projectSettings };
        const result = path.endsWith(".md")
          ? await compileMarkdownFile(path, written, compileOptions)
          : await compileTemplateFile(path, written, compileOptions);
        const error = viteCompileError(path, filename, written, result.diagnostics);
        if (error !== null) return this.error(error);
        for (const warning of result.diagnostics) this.warn(formatDiagnostic(warning, written, filename));
        if (hasQuery(id, CLIENT_QUERY)) {
          // A template without client code still loads, so the glob in `virtual:whippet/client` can skip it.
          return { code: result.client === "" ? "export default null;\n" : stripTypes(result.client), map: null };
        }
        return { code: stripTypes(result.code), map: null };
      },
    },
    hotUpdate(update) {
      // Templates re-render on the server, so the page reloads (decision 0473): the SSR environment drops the
      // changed module by itself and the next request renders the new template.
      const file = resolve(update.file);
      const template = TEMPLATE.test(file);
      if (!template && !stylesheets.has(file)) return undefined;
      const graph = this.environment.moduleGraph;
      const touched = [...update.modules];
      const generated = graph.getModuleById(`${STYLESHEET_PREFIX}${posix(file)}${STYLESHEET_SUFFIX}`);
      if (generated !== undefined) touched.push(generated);
      for (const module of touched) graph.invalidateModule(module, new Set(), update.timestamp, true);
      if (this.environment.name !== "client") return touched;
      if (options.reload !== false) this.environment.hot.send({ type: "full-reload" });
      return [];
    },
  };
}
