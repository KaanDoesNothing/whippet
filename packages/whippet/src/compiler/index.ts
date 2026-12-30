/**
 * The Whippet compiler. Pure: source text in, code and diagnostics out. No file access, no global state.
 *
 * `compile` runs the parser, then analysis, then code generation. Generation runs only when there are no
 * errors, so a broken file never produces half a module.
 */
import { analyze } from "./analyze";
import { generate } from "./codegen";
import type { Diagnostic } from "./diagnostics";
import { parse } from "./parser";

export type { Diagnostic, DiagnosticCode, Position, Span } from "./diagnostics";
// The formatter (prettier-plugin-whippet) prints from the syntax tree, so it needs the parser and node types.
export { parse, type ParseResult } from "./parser";
export type * as ast from "./ast";
export {
  compileMarkdown,
  type Highlight,
  type MarkdownHeading,
  type MarkdownOptions,
  type MarkdownResult,
} from "./markdown";
// Shadow TypeScript for `whippet check` and the ESLint parser (decision 0050).
export {
  declaration,
  mapShadowOffset,
  mapShadowRange,
  shadow,
  type MappedRange,
  type MappingRole,
  type ShadowMapping,
  type ShadowOptions,
  type ShadowResult,
} from "./shadow";

/** Options for {@link compile}. */
export interface CompileOptions {
  /** Path shown in diagnostics, for example `views/Login.whip`. */
  readonly filename: string;
  /** Stable component id, the project-relative path without extension, for example `examples/admin/views/Login`. */
  readonly id: string;
  /** `true` in development: adds source location comments to the output. Defaults to `false`. */
  readonly dev?: boolean;
}

/**
 * Result of {@link compile}. `code` is an ES module written in TypeScript (decision 0020): load it with
 * Bun's `ts` loader. It is empty when any error occurred.
 */
export interface CompileResult {
  readonly code: string;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * The component name for a file name: the base name without its extension.
 *
 * @example
 * ```ts
 * componentName("examples/admin/views/Login.whip"); // "Login"
 * ```
 */
export function componentName(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const dot = base.indexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/**
 * Compiles one `.whip` file to an ES module.
 *
 * @example
 * ```ts
 * const { code, diagnostics } = compile("h1 Hello {name}", { filename: "Hello.whip", id: "views/Hello" });
 * // In a Bun plugin: return { contents: code, loader: "ts" };
 * ```
 */
export function compile(source: string, options: CompileOptions): CompileResult {
  const parsed = parse(source, options.filename);
  const diagnostics = [...parsed.diagnostics, ...analyze(parsed.file, source, options.filename)];
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) return { code: "", diagnostics };
  const code = generate(parsed.file, {
    name: componentName(options.filename),
    id: options.id,
    filename: options.filename,
    dev: options.dev ?? false,
  });
  return { code, diagnostics };
}
