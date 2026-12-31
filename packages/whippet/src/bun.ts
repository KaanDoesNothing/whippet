/**
 * Bun loader and `Bun.build` plugin for `.whip` files, published as `whippet-lang/bun`.
 *
 * The same plugin object works in both places (decision 0031):
 * - at runtime, registered with `Bun.plugin()` from a `bunfig.toml` preload script;
 * - in production builds, passed to `Bun.build({ plugins: [whippetPlugin()] })`.
 */
import type { BunPlugin } from "bun";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { setupAssets } from "./assets/loader";
import type { AssetGraph } from "./assets/value";
import { clientSources, type ClientSources } from "./client/bundle";
import { formatDiagnostic } from "./compiler/codeframe";
import { compileMarkdownFile, compileTemplateFile } from "./compile-file";
import type { Diagnostic } from "./compiler/index";
import { layerProjectPath } from "./modules/project";
import { readSettings, type ProjectSettings } from "./settings";
import { setupStylesheets, styleImports, type StyleGraph } from "./styles/loader";

export type { StyleGraph, StyleRecord } from "./styles/loader";
export type { ClientSource, ClientSources } from "./client/bundle";
export type { AssetGraph, AssetRecord } from "./assets/value";

/**
 * Options of {@link whippetPlugin}.
 *
 * @example
 * ```ts
 * const options: WhippetPluginOptions = { root: import.meta.dir, dev: false };
 * ```
 */
export interface WhippetPluginOptions {
  /** Project root that component ids are relative to. Defaults to the working directory at startup. */
  readonly root?: string;
  /** Development output: readable code and source comments. Defaults to `NODE_ENV !== "production"`. */
  readonly dev?: boolean;
  /**
   * The Markdown and content settings of `whippet.config.ts` (decision 0160), or a function that reads them. By
   * default the config in `root` is read once, when the first `.md` file or `@markdown` block compiles.
   */
  readonly settings?: ProjectSettings | (() => Promise<ProjectSettings>);
  /**
   * Filled with every compiled template's and stylesheet's CSS and style imports, by absolute path. `whippet build`
   * passes one to extract each page's stylesheet (decision 0152).
   */
  readonly styles?: StyleGraph;
  /**
   * Filled with every compiled component's client module by component id (decision 0271). `whippet build` passes
   * one to bundle each page's client code; by default the process-wide record the Elysia plugin reads is used.
   */
  readonly clients?: ClientSources;
  /**
   * Filled with every imported image and font by served name (decision 0370). `whippet build` passes one to copy
   * them into the output; by default the process-wide record the Elysia plugin serves from is used.
   */
  readonly assets?: AssetGraph;
}

/**
 * Thrown when a `.whip` file has compile errors. The message lists every error with a code frame.
 *
 * @example
 * ```ts
 * try {
 *   await import("./Broken.whip");
 * } catch (error) {
 *   if (error instanceof WhippetCompileError) console.log(error.diagnostics.map((d) => d.code));
 * }
 * ```
 */
export class WhippetCompileError extends Error {
  /** Project-relative path of the file, with posix separators. */
  readonly filename: string;
  /** Every diagnostic of the file, errors and warnings. */
  readonly diagnostics: readonly Diagnostic[];

  constructor(filename: string, source: string, diagnostics: readonly Diagnostic[]) {
    const errors = diagnostics.filter((d) => d.severity === "error");
    const count = errors.length === 1 ? "1 error" : `${errors.length.toString()} errors`;
    const frames = errors.map((d) => formatDiagnostic(d, source, filename)).join("\n\n");
    super(`Cannot compile ${filename} (${count}):\n\n${frames}`);
    this.name = "WhippetCompileError";
    this.filename = filename;
    this.diagnostics = diagnostics;
  }
}

/**
 * Project-relative path of `file` with posix separators, also on Windows, so ids and error messages do not
 * depend on the machine. Throws when the file lies outside `root`.
 *
 * @example
 * ```ts
 * projectPath("C:\\app\\views\\Login.whip", "C:\\app"); // "views/Login.whip"
 * ```
 */
export function projectPath(file: string, root: string): string {
  // The UI kit's own files (decision 0520) get the same path under the package name wherever it is installed.
  const kit = relative(UI_KIT_DIR, resolve(file));
  if (kit !== "" && !kit.startsWith("..") && !isAbsolute(kit)) return `whippet-lang/ui/${kit.split(sep).join("/")}`;
  // So do the accounts system's ready pages and emails (decision 0566).
  const accounts = relative(ACCOUNTS_DIR, resolve(file));
  if (accounts !== "" && !accounts.startsWith("..") && !isAbsolute(accounts)) {
    return `whippet-lang/accounts/${accounts.split(sep).join("/")}`;
  }
  const path = relative(resolve(root), resolve(file));
  // Another drive on Windows gives an absolute path; `..` means the file is above the root.
  if (path === "" || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) {
    // A layer's file gets the path it has in a build's output, `.whippet/layers/<n>/...` (decision 0433).
    const layered = layerProjectPath(file, root);
    if (layered !== null) return layered;
    throw new Error(
      `${file} is outside the project root ${root}. Set \`root\` in whippetPlugin() to a folder that contains it.`,
    );
  }
  return path.split(sep).join("/");
}

/**
 * Stable component id: the project-relative path without the `.whip` extension (decision 0003).
 *
 * @example
 * ```ts
 * componentId("/repo/examples/admin/views/Login.whip", "/repo"); // "examples/admin/views/Login"
 * ```
 */
export function componentId(file: string, root: string): string {
  return projectPath(file, root).replace(/\.(?:whip|md)$/, "");
}

export { formatDiagnostic };

/** The folder of `whippet-lang/ui`'s components, which live in the package rather than in a project. */
const UI_KIT_DIR = fileURLToPath(new URL("./ui", import.meta.url));
/** The folder of the accounts pages and emails (decision 0566), which also live in the package. */
const ACCOUNTS_DIR = fileURLToPath(new URL("./accounts", import.meta.url));

// Compiled code imports this exact runtime, so the runtime always matches the compiler that produced the code,
// and `.whip` files compile even where `whippet-lang` is not resolvable from their folder (decision 0031).
const RUNTIME_PATH = fileURLToPath(new URL("./server/runtime.ts", import.meta.url));

/**
 * Creates the Bun plugin that compiles `.whip` imports. Register it at runtime from a `bunfig.toml` preload
 * script, and pass it to `Bun.build` for production bundles.
 *
 * @example
 * ```ts
 * // preload.ts, listed in bunfig.toml as `preload = ["./preload.ts"]`
 * import { plugin } from "bun";
 * import { whippetPlugin } from "whippet-lang/bun";
 *
 * plugin(whippetPlugin());
 *
 * // build.ts
 * await Bun.build({ entrypoints: ["./server.ts"], outdir: "dist", target: "bun", plugins: [whippetPlugin()] });
 * ```
 */
export function whippetPlugin(options: WhippetPluginOptions = {}): BunPlugin {
  const root = resolve(options.root ?? process.cwd());
  const dev = options.dev ?? Bun.env.NODE_ENV !== "production";
  let settings: Promise<ProjectSettings> | null = null;
  // Read lazily, so templates without Markdown never import the config. A config that imports a template with
  // Markdown would wait for itself; the guide says to keep templates out of the config.
  const projectSettings = (): Promise<ProjectSettings> => {
    const given = options.settings;
    settings ??=
      typeof given === "function" ? given() : given === undefined ? readSettings(root) : Promise.resolve(given);
    return settings;
  };

  return {
    name: "whippet",
    setup(build) {
      build.onResolve({ filter: /^whippet-lang\/runtime$/ }, (args) =>
        args.importer.endsWith(".whip") || args.importer.endsWith(".md") ? { path: RUNTIME_PATH } : undefined,
      );

      // The file is read on every load and nothing is cached, so `bun --hot` always sees the current template.
      build.onLoad({ filter: /\.whip$/ }, async (args) => {
        const written = await Bun.file(args.path).text();
        const filename = projectPath(args.path, root);
        const id = filename.replace(/\.whip$/, "");
        const result = await compileTemplateFile(args.path, written, {
          root,
          filename,
          dev,
          settings: projectSettings,
        });
        const { code, diagnostics } = result;
        if (diagnostics.some((d) => d.severity === "error")) {
          throw new WhippetCompileError(filename, written, diagnostics);
        }
        for (const warning of diagnostics) console.warn(formatDiagnostic(warning, written, filename));
        options.styles?.set(args.path, { css: result.css, uses: styleImports(result.input, args.path) });
        // The browser half of a component with client code (decision 0260), bundled per page (decision 0271).
        const clients = options.clients ?? clientSources();
        const { client } = result;
        if (client === "") clients.delete(id);
        else clients.set(id, { id, file: args.path, code: client });
        // Compiled code is TypeScript (decision 0020); Bun strips the types.
        return { contents: code, loader: "ts" };
      });

      // Markdown pages and imports compile to the same module shape as templates (decisions 0140 and 0160).
      build.onLoad({ filter: /\.md$/ }, async (args) => {
        const source = await Bun.file(args.path).text();
        const filename = projectPath(args.path, root);
        const { code, diagnostics } = await compileMarkdownFile(args.path, source, {
          root,
          filename,
          dev,
          settings: projectSettings,
        });
        if (diagnostics.some((d) => d.severity === "error")) {
          throw new WhippetCompileError(filename, source, diagnostics);
        }
        for (const warning of diagnostics) console.warn(formatDiagnostic(warning, source, filename));
        return { contents: code, loader: "ts" };
      });

      // Stylesheets imported from templates (decision 0151).
      setupStylesheets(build, root, RUNTIME_PATH, options.styles);

      // Images and fonts imported from templates or TypeScript (decision 0370).
      setupAssets(build, options.assets);
    },
  };
}
