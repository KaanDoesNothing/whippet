/**
 * Human-readable diagnostics: the message, the location and a code frame that underlines the span.
 */
import type { Diagnostic } from "./diagnostics";

const CONTEXT_LINES = 2;
const TAB = "  ";

/**
 * Formats a diagnostic with a code frame.
 *
 * @example
 * ```ts
 * formatDiagnostic(diagnostic, source, "views/Login.whip");
 * // error WHIP1001: Tabs are not allowed for indentation.
 * //   --> views/Login.whip:3:1
 * //    |
 * //  2 | @props
 * //  3 |   error: string | null
 * //    | ^
 * //    = help: Indent with two spaces per level.
 * ```
 */
export function formatDiagnostic(diagnostic: Diagnostic, source: string, filename: string): string {
  const { start } = diagnostic.span;
  const lines = [
    `${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`,
    `  --> ${filename}:${String(start.line)}:${String(start.column)}`,
    codeFrame(diagnostic, source),
  ];
  if (diagnostic.suggestion !== undefined) lines.push(`   = help: ${diagnostic.suggestion}`);
  return lines.join("\n");
}

/**
 * The code frame alone: up to two lines before the problem, the problem line, and carets under the span.
 * A span over several lines is underlined to the end of its first line. Tabs are shown as two spaces.
 *
 * @example
 * ```ts
 * codeFrame(diagnostic, "p(a=1)");
 * //    |
 * //  1 | p(a=1)
 * //    |   ^^^
 * ```
 */
export function codeFrame(diagnostic: Diagnostic, source: string): string {
  const sourceLines = source.split(/\r?\n/);
  const { start, end } = diagnostic.span;
  const lineNumber = Math.min(Math.max(start.line, 1), sourceLines.length);
  const first = Math.max(1, lineNumber - CONTEXT_LINES);
  const width = String(lineNumber).length;
  const gutter = (label: string): string => ` ${label.padStart(width)} |`;
  const out = [gutter("")];
  for (let n = first; n <= lineNumber; n++) {
    const text = (sourceLines[n - 1] ?? "").replaceAll("\t", TAB);
    out.push(text === "" ? gutter(String(n)) : `${gutter(String(n))} ${text}`);
  }
  const line = sourceLines[lineNumber - 1] ?? "";
  const from = start.column - 1;
  const to = end.line === start.line ? Math.max(end.column - 1, from + 1) : Math.max(line.length, from + 1);
  const pad = displayWidth(line.slice(0, from));
  const length = Math.max(1, displayWidth(line.slice(from, to)));
  out.push(`${gutter("")} ${" ".repeat(pad)}${"^".repeat(length)}`);
  return out.join("\n");
}

function displayWidth(text: string): number {
  let width = 0;
  for (const c of text) width += c === "\t" ? TAB.length : 1;
  return width;
}
