/**
 * The style half of the Bun plugin (decisions 0151 and 0153): stylesheet files imported from templates become
 * modules whose default export is the compiled CSS, and a build can record every file's styles to extract them
 * into one stylesheet per page.
 */
import type { PluginBuilder } from "bun";
import { dirname, relative, sep } from "node:path";
import { parse } from "../compiler/index";
import { compileStylesheet } from "./compile";

/**
 * One file of a style graph: its final CSS and the absolute paths of the files it imports that may carry styles.
 *
 * @example
 * ```ts
 * const record: StyleRecord = { css: ".card{padding:1rem}", uses: ["/app/styles/tokens.css"] };
 * ```
 */
export interface StyleRecord {
  readonly css: string | null;
  readonly uses: readonly string[];
}

/**
 * Filled by `whippetPlugin({ styles })` during `Bun.build`: every compiled template and stylesheet by absolute
 * path. `whippet build` reads it to write each page's stylesheet.
 *
 * @example
 * ```ts
 * const styles: StyleGraph = new Map();
 * await Bun.build({ entrypoints, plugins: [whippetPlugin({ root, styles })] });
 * ```
 */
export type StyleGraph = Map<string, StyleRecord>;

const STYLESHEET = /\.(?:css|scss|sass|less)$/i;
const STYLE_IMPORT = /\.(?:whip|md|css|scss|sass|less)$/;
const NAMESPACE = "whippet-stylesheet";

/** Whether a module may import stylesheets through Whippet: templates, Markdown and stylesheets themselves. */
const isTemplate = (path: string): boolean => /\.(?:whip|md)$/.test(path);

/**
 * Resolves the imports of a template that may carry styles, as absolute paths, in source order.
 *
 * @example
 * ```ts
 * styleImports(source, "/app/pages/index.whip"); // ["/app/components/Card.whip", "/app/theme.css"]
 * ```
 */
export function styleImports(source: string, path: string): string[] {
  const out: string[] = [];
  for (const node of parse(source, path).file.imports) {
    if (node.typeOnly || !STYLE_IMPORT.test(node.source)) continue;
    try {
      out.push(Bun.resolveSync(node.source, dirname(path)));
    } catch {
      // The bundler reports the unresolvable import itself.
    }
  }
  return out;
}

const posix = (path: string): string => path.split(sep).join("/");

/**
 * Registers stylesheet handling on a Bun plugin: `.css`, `.scss`, `.sass` and `.less` imported from a `.whip`
 * or `.md` file load as `stylesheet(id, css)`. Imports from other files are left to Bun.
 *
 * @example
 * ```ts
 * setup(build) {
 *   setupStylesheets(build, root, runtimePath, graph);
 * }
 * ```
 */
export function setupStylesheets(build: PluginBuilder, root: string, runtime: string, graph?: StyleGraph): void {
  build.onResolve({ filter: STYLESHEET }, (args) => {
    if (!isTemplate(args.importer)) return undefined;
    return { path: Bun.resolveSync(args.path, dirname(args.importer)), namespace: NAMESPACE };
  });
  build.onResolve({ filter: /^whippet-lang\/runtime$/ }, (args) =>
    STYLESHEET.test(args.importer) ? { path: runtime } : undefined,
  );
  build.onLoad({ filter: STYLESHEET, namespace: NAMESPACE }, async (args) => {
    const css = await compileStylesheet(args.path, root);
    graph?.set(args.path, { css, uses: [] });
    const id = posix(relative(root, args.path));
    return {
      contents: `import { stylesheet } from "whippet-lang/runtime";\nexport default stylesheet(${JSON.stringify(id)}, ${JSON.stringify(css)});\n`,
      loader: "ts",
    };
  });
}
