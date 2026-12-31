/**
 * The browser scripts of `whippet build` made with `vite build` (decision 0476), for a project with `vite` in its
 * config: the same entries as the `Bun.build` path (`client/scripts.ts`), through the project's Vite config and its
 * plugins, one minified ES module each. Vite is imported only when a build asks for it, so it stays optional.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, Rolldown } from "vite";
import type { ClientSource } from "../client/bundle";
import type { BrowserScripts } from "../client/scripts";

const CLIENT_DIR = fileURLToPath(new URL("../client/", import.meta.url));
const RUNTIME_ENTRY = `${CLIENT_DIR}index.ts`;
const PUSH_ENTRY = `${CLIENT_DIR}push/entry.ts`;
const NAVIGATION_ENTRY = `${CLIENT_DIR}navigate/entry.ts`;
const ANIMATOR = `${CLIENT_DIR}animate/index.ts`;
/** The URL checks, which page bundles import from the runtime (decision 0682). */
const URL_CHECKS = fileURLToPath(new URL("../server/url", import.meta.url));
const CORE_URL = "\0whippet-core-url.js";
const FETCH = `${CLIENT_DIR}fetch.ts`;

const ENTRY_ID = "\0whippet-client-entry.js";
const MODULE_PREFIX = "\0whippet-client-module:";

// Client modules are TypeScript (decision 0020); stripped exactly as the Bun path strips them.
const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });

/**
 * Options of {@link viteScripts}.
 *
 * @example
 * ```ts
 * const options: ViteScriptsOptions = { root: "/repo/site", config: "vite.config.ts" };
 * ```
 */
export interface ViteScriptsOptions {
  /** The project folder, Vite's root. */
  readonly root: string;
  /** The Vite config file, relative to `root`; by default Vite looks for `vite.config.*` in `root`. */
  readonly config?: string;
}

/** The entry chunk of a `vite build` with `write: false`. */
function entryCode(output: unknown, what: string): string {
  const outputs: unknown[] = Array.isArray(output) ? output : [output];
  for (const item of outputs) {
    // A build without `watch` resolves to RolldownOutput objects.
    const chunks = (item as Rolldown.RolldownOutput | null)?.output ?? [];
    for (const chunk of chunks) if (chunk.type === "chunk" && chunk.isEntry) return chunk.code;
  }
  throw new Error(`whippet: vite build gave no entry chunk for ${what}.`);
}

/** The plugin that serves one page's client bundle entry and its modules, as `bundleClient` does under Bun. */
function clientPlugin(sources: readonly ClientSource[], runtimeImport: string): Plugin {
  const entry = [
    `import { register } from "whippet:runtime";`,
    ...sources.map((_, i) => `import m${String(i)} from "${MODULE_PREFIX}${String(i)}.js";`),
    `register({ ${sources.map((source, i) => `${JSON.stringify(source.id)}: m${String(i)}`).join(", ")} });`,
  ].join("\n");
  const sourceOf = (id: string): ClientSource | undefined =>
    sources[Number(id.slice(MODULE_PREFIX.length).replace(/\.js$/, ""))];
  return {
    name: "whippet-client-bundle",
    enforce: "pre",
    async resolveId(source, importer) {
      if (source === ENTRY_ID) return ENTRY_ID;
      if (source.startsWith(MODULE_PREFIX)) return source;
      // Kept as written: the runtime is a separate, shared file next to the bundles (decision 0271).
      if (source === "whippet:runtime") return { id: runtimeImport, external: true };
      if (source === "whippet:animate") return ANIMATOR;
      // The block helpers and their pieces (decision 0682): `whippet:template-tag` is `client/template-tag.ts`.
      if (/^whippet:template(?:-tag|-spread)?$/.test(source))
        return `${CLIENT_DIR}${source.slice("whippet:".length)}.ts`;
      // The runtime holds the URL checks and exports them, so the bundle does not carry a second copy.
      if (importer !== undefined && /(?:^|\/)url$/.test(source) && resolve(dirname(importer), source) === URL_CHECKS) {
        return CORE_URL;
      }
      if (source === "whippet:fetch") return FETCH;
      const from = importer?.startsWith(MODULE_PREFIX) === true ? sourceOf(importer) : undefined;
      // A client module's own imports (stores) resolve from its template's folder.
      if (from !== undefined) return this.resolve(source, `${dirname(from.file)}/_.ts`, { skipSelf: true });
      return null;
    },
    async load(id) {
      if (id === ENTRY_ID) return entry;
      if (id === CORE_URL) {
        const names = Object.keys(await import("../server/url"));
        return `export { ${names.join(", ")} } from "whippet:runtime";`;
      }
      if (!id.startsWith(MODULE_PREFIX)) return null;
      const source = sourceOf(id);
      if (source === undefined) throw new Error(`whippet: no client module ${id}.`);
      return transpiler.transformSync(source.code);
    },
  };
}

/**
 * The browser scripts made with `vite build`, through the project's Vite config.
 *
 * @example
 * ```ts
 * const scripts = viteScripts({ root });
 * const runtime = await scripts.runtime();
 * ```
 */
export function viteScripts(options: ViteScriptsOptions): BrowserScripts {
  const bundle = async (input: string, what: string, plugins: Plugin[] = []): Promise<string> => {
    const { build } = await import("vite");
    const output = await build({
      root: options.root,
      ...(options.config === undefined ? {} : { configFile: options.config }),
      logLevel: "silent",
      mode: "production",
      plugins,
      // One self-contained module per script, like the Bun path: no HTML, no public folder, no preload helper.
      build: {
        write: false,
        minify: true,
        target: "esnext",
        copyPublicDir: false,
        modulePreload: false,
        rolldownOptions: { input, output: { format: "es", codeSplitting: false } },
      },
    });
    return entryCode(output, what);
  };
  return {
    runtime: () => bundle(RUNTIME_ENTRY, "the browser runtime"),
    push: () => bundle(PUSH_ENTRY, "the push script"),
    navigation: () => bundle(NAVIGATION_ENTRY, "the navigation script"),
    client: (sources, runtimeImport) =>
      bundle(ENTRY_ID, `the client modules of ${sources.map((s) => s.id).join(", ")}`, [
        clientPlugin(sources, runtimeImport),
      ]),
  };
}
