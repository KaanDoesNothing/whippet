/**
 * Turns offsets into source positions for diagnostics found after parsing.
 */
import type { Code } from "../ast";
import type { Position, Span } from "../diagnostics";

/**
 * The 1-based line and column of a 0-based offset in `source`.
 *
 * @example
 * ```ts
 * positionAt("a\nbc", 3); // { offset: 3, line: 2, column: 2 }
 * ```
 */
export function positionAt(source: string, offset: number): Position {
  const clamped = Math.max(0, Math.min(offset, source.length));
  const lineStart = source.lastIndexOf("\n", clamped - 1) + 1;
  let line = 1;
  for (let i = source.indexOf("\n"); i !== -1 && i < clamped; i = source.indexOf("\n", i + 1)) line += 1;
  return { offset: clamped, line, column: clamped - lineStart + 1 };
}

/**
 * The source span of `length` characters starting at `index` inside embedded code, using the code's line
 * starts because common indentation was removed from multi-line code.
 *
 * @example
 * ```ts
 * codeSpan(source, code, 0, 7); // the first seven characters of the expression
 * ```
 */
export function codeSpan(source: string, code: Code, index: number, length: number): Span {
  const before = code.code.slice(0, index);
  const line = before.split("\n").length - 1;
  const column = index - (before.lastIndexOf("\n") + 1);
  const start = (code.lineStarts[line] ?? code.span.start.offset) + column;
  return { start: positionAt(source, start), end: positionAt(source, start + length) };
}
