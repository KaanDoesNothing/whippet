/**
 * The Whippet compiler. Pure: source text in, code and diagnostics out. No file access, no global state.
 *
 * `compile` runs the parser, then analysis, then code generation. Generation runs only when there are no
 * errors, so a broken file never produces half a module.
 */
import { analyzeFile } from "./analyze";
import { clientModule } from "./client/module";
import { browserTemplate, generate } from "./codegen";
import type { TemplatePiece } from "./codegen/writer";
import type { Diagnostic } from "./diagnostics";
import { parse } from "./parser";
import { compileStyle } from "./style/index";
import { lex } from "./lexer";
import type { Highlight } from "./markdown";
import { renderMarkdownBlocks } from "./markdown/template-block";
import { withParseCache } from "./ts";

export type { Diagnostic, DiagnosticCode, Position, Span } from "./diagnostics";
// The formatter (prettier-plugin-whippet) prints from the syntax tree, so it needs the parser and node types.
export { parse, type ParseResult } from "./parser";
export { propLocal } from "./props";
export type * as ast from "./ast";
export {
  compileMarkdown,
  type Highlight,
  type MarkdownHeading,
  type MarkdownOptions,
  type MarkdownResult,
} from "./markdown";
// Component styles (decisions 0005 and 0150): the loader runs preprocessors and maps their errors with these.
export {
  findInterpolations,
  scopeAttribute,
  scopeCss,
  styleHeader,
  styleSpan,
  type CssProblem,
  type ScopedCss,
} from "./style/index";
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

/**
 * Options for {@link compile}.
 *
 * @example
 * ```ts
 * const options: CompileOptions = { filename: "views/Login.whip", id: "views/Login", dev: true };
 * const { code } = compile(source, options);
 * ```
 */
export interface CompileOptions {
  /** Path shown in diagnostics, for example `views/Login.whip`. */
  readonly filename: string;
  /** Stable component id, the project-relative path without extension, for example `examples/admin/views/Login`. */
  readonly id: string;
  /** `true` in development: adds source location comments to the output. Defaults to `false`. */
  readonly dev?: boolean;
  /**
   * The `@style` section after the loader's preprocessor (Sass, Less, PostCSS) ran, as plain CSS that is not yet
   * scoped. Without it, `@style` and `@style css` are used as written and other languages are WHIP3007.
   */
  readonly css?: string;
  /** For `@markdown` blocks: highlights fenced code at compile time, as for `.md` files (decision 0162). */
  readonly markdown?: { readonly highlight?: Highlight };
}

/**
 * Result of {@link compile}. `code` is an ES module written in TypeScript (decision 0020): load it with
 * Bun's `ts` loader. It is empty when any error occurred.
 *
 * @example
 * ```ts
 * const result: CompileResult = compile(source, { filename: "Card.whip", id: "Card" });
 * for (const diagnostic of result.diagnostics) console.error(diagnostic.code, diagnostic.message);
 * ```
 */
export interface CompileResult {
  readonly code: string;
  readonly diagnostics: readonly Diagnostic[];
  /** The component's final, scoped CSS when it has a non-empty `@style` section; the build extracts it. */
  readonly css?: string;
  /**
   * The component's client module (decisions 0260, 0261 and 0270) when it has `@client` or browser code: an ES
   * module in TypeScript whose default export holds the browser functions the markup refers to by index. The Bun
   * plugin bundles the client modules of a page into one script.
   */
  readonly client?: string;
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
  // The parser, analysis and code generation read the same pieces of code; oxc parses each once (decision 0256).
  return withParseCache(() => compileFile(source, options));
}

function compileFile(source: string, options: CompileOptions): CompileResult {
  const parsed = parse(source, options.filename);
  const analysis = analyzeFile(parsed.file, source, options.filename);
  const diagnostics = [...parsed.diagnostics, ...analysis.diagnostics];
  const style =
    parsed.file.style === null
      ? null
      : compileStyle(
          source,
          parsed.file.style,
          options.css === undefined ? { id: options.id } : { id: options.id, css: options.css },
        );
  if (style !== null) diagnostics.push(...style.diagnostics);
  // `@markdown` blocks render at compile time (decision 0162); only files that have one pay for it.
  const markdown = source.includes("@markdown")
    ? renderMarkdownBlocks(
        parsed.file.body,
        source,
        options.filename,
        lex(source).lines,
        options.markdown?.highlight ?? null,
      )
    : null;
  if (markdown !== null) diagnostics.push(...markdown.diagnostics);
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) return { code: "", diagnostics };
  const { plan } = analysis;
  const code = generate(parsed.file, {
    client: plan,
    name: componentName(options.filename),
    id: options.id,
    filename: options.filename,
    dev: options.dev ?? false,
    ...(style === null ? {} : { style: { css: style.css, attribute: style.attribute } }),
    ...(markdown === null ? {} : { markdown: markdown.blocks }),
  });
  // Each client-rendered block's render function, written by the same code generation as the server's (0501).
  const pieces = new Set<TemplatePiece>();
  for (const block of plan.blocks.values()) {
    plan.fns[block.fn] = browserTemplate(block.browser, style?.attribute ?? null, pieces);
  }
  const client =
    plan.browser || plan.animate
      ? { client: clientModule(parsed.file, plan, analysis.names.stores, options.filename, pieces) }
      : {};
  return style === null || style.css === null
    ? { code, diagnostics, ...client }
    : { code, diagnostics, css: style.css, ...client };
}
