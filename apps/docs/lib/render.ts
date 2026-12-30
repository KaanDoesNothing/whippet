/**
 * Renders `.whip` files to HTML strings in the build process, through Whippet's public API: templates load
 * through the `whippet-lang/bun` plugin and render with each component's `render()`. Nothing here imitates
 * the compiler; if it is not ready, the build stops and says so.
 */
import { plugin } from "bun";
import { relative, resolve } from "node:path";
import type { Component, Context } from "whippet-lang";
import { formatDiagnostic, whippetPlugin } from "whippet-lang/bun";
import { compile, type Diagnostic } from "whippet-lang/compiler";

/** Thrown when a part of Whippet the docs depend on is not built yet. */
export class NotReadyError extends Error {
  override readonly name = "NotReadyError";
}

/** Component ids and paths in messages are relative to the repository root. */
const root = resolve(import.meta.dir, "../../..");

const projectPath = (file: string) => relative(root, file).replaceAll("\\", "/");

/** Compiles one file, turning a compiler that is not wired up yet into a clear message instead of a stack trace. */
export function compileFile(source: string, file: string) {
  const filename = projectPath(file);
  try {
    return compile(source, { filename, id: filename.replace(/\.whip$/, "") });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new NotReadyError(`compiler not ready: compile() threw while compiling ${filename} (${reason})`);
  }
}

/** The compiler's own message for a diagnostic, with its code frame. */
export const describe = (source: string, file: string, diagnostic: Diagnostic) =>
  formatDiagnostic(diagnostic, source, projectPath(file));

/** Renders a `.whip` file with props to an HTML string. */
export type Renderer = (file: string, props: object) => Promise<string>;

function isComponent(value: unknown): value is Component<object> {
  return typeof value === "object" && value !== null && "render" in value && typeof value.render === "function";
}

/** Checks that the compiler works, registers the `.whip` loader and returns a renderer. */
export function createRenderer(): Renderer {
  compileFile("p ready", resolve(import.meta.dir, "probe.whip"));
  // Runtime plugins register synchronously; the returned promise only matters for bundler plugins.
  void plugin(whippetPlugin({ root, dev: false }));

  // The docs are not served per request, so there is no request context; no page reads it.
  // An empty object stands in for the application's Context, which the admin example augments.
  const context = {} as Context;

  return async (file, props) => {
    const module: unknown = await import(file);
    const component = typeof module === "object" && module !== null && "default" in module ? module.default : null;
    if (!isComponent(component)) throw new Error(`${projectPath(file)} does not export a Whippet component`);
    return component.render(props, { slots: {}, context });
  };
}
