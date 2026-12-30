/**
 * Line lookups on the original `.whip` text. The printer keeps much of the source as written (text, verbatim
 * code), so it needs to find line starts, line ends and blank lines quickly.
 */
import type { ast } from "whippet-lang/compiler";

/** The source text with the offset where each line starts. */
export interface Source {
  readonly text: string;
  readonly lineStarts: readonly number[];
}

/**
 * Indexes the lines of a source text.
 *
 * @example
 * ```ts
 * indexLines("a\nb").lineStarts; // [0, 2]
 * ```
 */
export function indexLines(text: string): Source {
  const lineStarts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lineStarts.push(i + 1);
  return { text, lineStarts };
}

/** Index of the line holding `offset`. */
export function lineIndexAt(source: Source, offset: number): number {
  const starts = source.lineStarts;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((starts[mid] ?? 0) <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Offset where the line holding `offset` starts. */
export function lineStartAt(source: Source, offset: number): number {
  return source.lineStarts[lineIndexAt(source, offset)] ?? 0;
}

/** Offset of the line break (or the end of the text) ending the line holding `offset`. */
export function lineEndAt(source: Source, offset: number): number {
  const end = source.text.indexOf("\n", offset);
  return end === -1 ? source.text.length : end;
}

/** True when line `index` exists and holds only whitespace. */
export function isBlankLine(source: Source, index: number): boolean {
  const start = source.lineStarts[index];
  if (start === undefined) return false;
  const next = source.lineStarts[index + 1];
  return source.text.slice(start, next ?? source.text.length).trim() === "";
}

/** True when the line just above the one holding `offset` is blank. */
export function blankLineBefore(source: Source, offset: number): boolean {
  return isBlankLine(source, lineIndexAt(source, offset) - 1);
}

/** Embedded code exactly as written, with any later lines at their original indentation. */
export function verbatim(source: Source, code: ast.Code): string {
  return source.text.slice(code.span.start.offset, code.span.end.offset);
}

/** Number of spaces at the start of the line holding `offset`, as written. */
export function indentAt(source: Source, offset: number): number {
  const start = lineStartAt(source, offset);
  let i = start;
  while (source.text[i] === " ") i++;
  return i - start;
}
