/**
 * Compiles a `@style` section (decisions 0005 and 0150): scopes the stylesheet to the component and reports
 * problems as WHIP diagnostics. Pure: preprocessors (Sass, Less, PostCSS) run in the loader, which passes their
 * output as `css`.
 */
import type { StyleSection } from "../ast";
import { codeSpan, positionAt } from "../codegen/positions";
import type { Diagnostic, Span } from "../diagnostics";
import { scopeAttribute } from "./hash";
import { scopeCss } from "./scope";

export { scopeAttribute } from "./hash";
export { findInterpolations, type Interpolation } from "./interpolation";
export { scopeCss, type CssProblem, type ScopedCss } from "./scope";

/** Result of {@link compileStyle}. */
export interface CompiledStyle {
  /** The final CSS, or `null` when the section is empty. */
  readonly css: string | null;
  /** The attribute every element of the component carries, or `null` for global or empty styles. */
  readonly attribute: string | null;
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * The span of the `@style ...` line, where problems that cannot be placed in the stylesheet are reported.
 *
 * @example
 * ```ts
 * styleHeader(source, style); // from `@` to the end of the `@style scss` line
 * ```
 */
export function styleHeader(source: string, style: StyleSection): Span {
  const start = style.span.start.offset;
  const lineEnd = source.indexOf("\n", start);
  const end = lineEnd === -1 ? source.length : lineEnd;
  return { start: style.span.start, end: positionAt(source, source[end - 1] === "\r" ? end - 1 : end) };
}

/**
 * The `.whip` span of a 1-based line and column inside the stylesheet text, as preprocessors report them. A
 * position past the stylesheet (an error in an imported partial, say) falls back to the header.
 *
 * @example
 * ```ts
 * styleSpan(source, style, 2, 5); // the fifth character of the section's second line
 * ```
 */
export function styleSpan(source: string, style: StyleSection, line: number, column: number): Span {
  const lines = style.source.code.split("\n");
  const text = lines[line - 1];
  if (text === undefined || line < 1) return styleHeader(source, style);
  const before = lines.slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0);
  const col = Math.min(Math.max(column - 1, 0), text.length);
  return codeSpan(source, style.source, before + col, col < text.length ? 1 : 0);
}

/**
 * Scopes and checks a `@style` section. `css` is the preprocessor's output when the loader ran one; without it,
 * a `css` section is used as written and any other language is WHIP3007.
 *
 * @example
 * ```ts
 * const { css, attribute } = compileStyle(source, file.style, { id: "app/components/Card" });
 * ```
 */
export function compileStyle(
  source: string,
  style: StyleSection,
  options: { readonly id: string; readonly css?: string },
): CompiledStyle {
  const header = styleHeader(source, style);
  if (options.css === undefined && style.lang !== "css") {
    const diagnostic: Diagnostic = {
      code: "WHIP3007",
      severity: "error",
      message: `\`@style ${style.lang}\` needs a preprocessor, which only the whippet-lang/bun loader runs.`,
      span: header,
      suggestion: "Import the file through the loader, or write the section as plain CSS with `@style`.",
    };
    return { css: null, attribute: null, diagnostics: [diagnostic] };
  }
  const input = options.css ?? style.source.code;
  if (input.trim() === "") return { css: null, attribute: null, diagnostics: [] };
  const attribute = style.scoped ? scopeAttribute(options.id) : null;
  const result = scopeCss(input, attribute);
  // Positions in the preprocessor's output say nothing about the `.whip` file, so those go on the header.
  const mapped = options.css === undefined;
  const diagnostics = result.problems.map((problem): Diagnostic => {
    const span = mapped ? codeSpan(source, style.source, problem.start, problem.end - problem.start) : header;
    const base = { code: "WHIP3006", severity: "error", message: problem.message, span } as const;
    return problem.suggestion === undefined ? base : { ...base, suggestion: problem.suggestion };
  });
  return { css: result.css.trim(), attribute, diagnostics };
}
