/**
 * State of one Markdown compile: the source, its lines and the diagnostics found so far.
 * Positions are always offsets into the whole file, frontmatter included, so every diagnostic points at the
 * line and column an editor shows.
 */
import type { Diagnostic, DiagnosticCode, Severity } from "../diagnostics";
import { spanAt, type Line } from "../lexer";

export interface MarkdownState {
  readonly source: string;
  readonly filename: string;
  readonly lines: readonly Line[];
  readonly diagnostics: Diagnostic[];
}

/**
 * Records a diagnostic for `[start, end)`.
 *
 * @example
 * ```ts
 * report(state, "WHIP6003", 10, 14, "`::` needs a component name.", "Write `::Name`.");
 * ```
 */
export function report(
  state: MarkdownState,
  code: DiagnosticCode,
  start: number,
  end: number,
  message: string,
  suggestion?: string,
  severity: Severity = "error",
): void {
  const base = { code, severity, message, span: spanAt(state.lines, start, end) };
  state.diagnostics.push(suggestion === undefined ? base : { ...base, suggestion });
}
