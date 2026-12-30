/**
 * Compiles and renders the docs' code samples through Whippet's public API: templates load through the
 * `whippet-lang/bun` plugin and render with each component's `render()`. Pages themselves are rendered by the
 * framework (`whippet dev`, `whippet build --prerender`); only the samples, which are not part of the app, need this.
 */
import { plugin } from "bun";
import { relative } from "node:path";
import type { Component, Context } from "whippet-lang";
import { formatDiagnostic, whippetPlugin } from "whippet-lang/bun";
import { compile, parse, type Diagnostic } from "whippet-lang/compiler";
import { REPO_ROOT } from "./paths";

const projectPath = (file: string) => relative(REPO_ROOT, file).replaceAll("\\", "/");

/**
 * Compiles one sample; ids and paths in messages are relative to the repository root.
 *
 * @example
 * compileFile("p Hello", "/repo/apps/docs/src/samples/start/Hello.whip").diagnostics; // []
 */
export function compileFile(source: string, file: string) {
  const filename = projectPath(file);
  return compile(source, { filename, id: filename.replace(/\.whip$/, "") });
}

/**
 * Parses one sample into its syntax tree, with the same file name as {@link compileFile}.
 *
 * @example
 * parseFile("p Hello", "/repo/apps/docs/src/samples/start/Hello.whip").file.body.length; // 1
 */
export function parseFile(source: string, file: string) {
  return parse(source, projectPath(file));
}

/**
 * The compiler's own message for a diagnostic, with its code frame.
 *
 * @example
 * describe(source, file, diagnostics[0]); // "error WHIP1001: ..."
 */
export const describe = (source: string, file: string, diagnostic: Diagnostic) =>
  formatDiagnostic(diagnostic, source, projectPath(file));

/** Renders a `.whip` file with props to an HTML string. */
export type Renderer = (file: string, props: object) => Promise<string>;

function isComponent(value: unknown): value is Component<object> {
  return typeof value === "object" && value !== null && "render" in value && typeof value.render === "function";
}

/**
 * Registers the `.whip` loader for the samples and returns a renderer. Under `whippet dev` the app's own loader is
 * registered first and compiles them; either way the sample renders through the real compiler.
 *
 * @example
 * const render = createRenderer();
 * await render("/repo/apps/docs/src/samples/start/Hello.whip", {});
 */
export function createRenderer(): Renderer {
  // Runtime plugins register synchronously; the returned promise only matters for bundler plugins.
  void plugin(whippetPlugin({ root: REPO_ROOT, dev: false }));

  // Samples are not served per request, so there is no request context; no sample reads it.
  // An empty object stands in for the application's Context, which the admin example augments.
  const context = {} as Context;

  return async (file, props) => {
    const module: unknown = await import(file);
    const component = typeof module === "object" && module !== null && "default" in module ? module.default : null;
    if (!isComponent(component)) throw new Error(`${projectPath(file)} does not export a Whippet component`);
    return component.render(props, { slots: {}, context });
  };
}
