/**
 * Line-oriented lexing. Whippet's structure is carried by indentation, so the lexer only splits the
 * source into physical lines and measures their indentation. Everything finer grained depends on
 * context (markup text is not code, code may span lines), so the parser handles it.
 */
import type { Position, Span } from "./diagnostics";

/** One physical line of a `.whip` file. Offsets are 0-based UTF-16 indexes into the source. */
export interface Line {
  /** Offset of the first character of the line. */
  readonly start: number;
  /** Offset just past the last character, before `\r\n` or `\n`. */
  readonly end: number;
  /** Offset of the first character after the leading spaces and tabs. */
  readonly contentStart: number;
  /** Width of the indentation, counting a tab as two spaces so recovery can continue sensibly. */
  readonly indentWidth: number;
  /** Offset of the first tab inside the indentation, or `-1`. */
  readonly tabAt: number;
  /** `true` when the line holds only whitespace. */
  readonly blank: boolean;
}

/** The lines of a source text, with the lookup tables the parser needs. */
export interface Lexed {
  readonly source: string;
  readonly lines: readonly Line[];
}

/**
 * Splits a source into lines and measures each line's indentation.
 *
 * @example
 * ```ts
 * const { lines } = lex("p\n  | Hi");
 * lines[1]?.indentWidth; // 2
 * ```
 */
export function lex(source: string): Lexed {
  const lines: Line[] = [];
  let start = 0;
  for (;;) {
    const newline = source.indexOf("\n", start);
    const rawEnd = newline === -1 ? source.length : newline;
    const end = rawEnd > start && source.charCodeAt(rawEnd - 1) === 13 ? rawEnd - 1 : rawEnd;
    lines.push(measure(source, start, end));
    if (newline === -1) break;
    start = newline + 1;
  }
  return { source, lines };
}

function measure(source: string, start: number, end: number): Line {
  let i = start;
  // A byte order mark belongs to the encoding, not the indentation.
  if (i === 0 && source.charCodeAt(0) === 0xfeff) i = 1;
  let width = 0;
  let tabAt = -1;
  for (; i < end; i++) {
    const c = source.charCodeAt(i);
    if (c === 32) width += 1;
    else if (c === 9) {
      if (tabAt === -1) tabAt = i;
      width += 2;
    } else break;
  }
  return { start, end, contentStart: i, indentWidth: width, tabAt, blank: i === end };
}

/**
 * Index of the line containing `offset`. An offset on a line break belongs to the line it ends.
 *
 * @example
 * ```ts
 * lineIndexAt(lex("a\nb").lines, 2); // 1
 * ```
 */
export function lineIndexAt(lines: readonly Line[], offset: number): number {
  let low = 0;
  let high = lines.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    const line = lines[mid];
    if (line !== undefined && line.start <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * Converts an offset to a 1-based line and column.
 *
 * @example
 * ```ts
 * positionAt(lex("a\nbc").lines, 3); // { offset: 3, line: 2, column: 2 }
 * ```
 */
export function positionAt(lines: readonly Line[], offset: number): Position {
  const index = lineIndexAt(lines, offset);
  const start = lines[index]?.start ?? 0;
  return { offset, line: index + 1, column: offset - start + 1 };
}

/**
 * Builds a span for the half-open range `[start, end)`.
 *
 * @example
 * ```ts
 * spanAt(lex("abc").lines, 0, 2).end.column; // 3
 * ```
 */
export function spanAt(lines: readonly Line[], start: number, end: number): Span {
  return { start: positionAt(lines, start), end: positionAt(lines, Math.max(start, end)) };
}
