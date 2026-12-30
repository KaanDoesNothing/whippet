/**
 * Shared state of one parse run and the helpers every part of the parser uses to read lines and
 * report diagnostics. The state is a plain object owned by a single `parse` call.
 */
import type { ClientSection, Import, PropsSection, RouteSection, ServerSection, StyleSection } from "../ast";
import type { Diagnostic, DiagnosticCode, Span } from "../diagnostics";
import { lineIndexAt, spanAt, type Line } from "../lexer";

/** Sections collected while parsing; they become the `File` node at the end. */
export interface Sections {
  readonly imports: Import[];
  props: PropsSection | null;
  route: RouteSection | null;
  server: ServerSection | null;
  client: ClientSection | null;
  style: StyleSection | null;
}

export interface Context {
  readonly source: string;
  /** Only used in internal error messages; diagnostics carry positions, and callers add the name. */
  readonly filename: string;
  readonly lines: readonly Line[];
  readonly diagnostics: Diagnostic[];
  readonly sections: Sections;
  /** Index of the next line no construct has consumed yet. */
  cursor: number;
  /** Position in the section order reached so far; see `sections.ts`. */
  phase: number;
  /** Lines whose indentation was already checked, so peeking twice reports once. */
  readonly checkedIndent: Set<number>;
  /** Ranges cut short by an unclosed bracket; code inside them is not validated again. */
  readonly truncated: [number, number][];
  /** `code@offset` of every diagnostic so far. */
  readonly reported: Set<string>;
}

/** Creates the state for one parse run. */
export function createContext(source: string, filename: string, lines: readonly Line[]): Context {
  return {
    source,
    filename,
    lines,
    diagnostics: [],
    sections: { imports: [], props: null, route: null, server: null, client: null, style: null },
    cursor: 0,
    phase: 0,
    checkedIndent: new Set(),
    truncated: [],
    reported: new Set(),
  };
}

/** The span of `[start, end)`. */
export function span(ctx: Context, start: number, end: number): Span {
  return spanAt(ctx.lines, start, end);
}

/** Records a diagnostic. Every parse error goes through here. */
export function report(
  ctx: Context,
  code: DiagnosticCode,
  start: number,
  end: number,
  message: string,
  suggestion?: string,
): void {
  // Nested readers can meet the same problem (an unclosed quote inside an unclosed list); report it once.
  const key = `${code}@${String(start)}`;
  if (ctx.reported.has(key)) return;
  ctx.reported.add(key);
  // A one-character span at the end of the file would reach past it; keep spans inside the source.
  const limit = ctx.source.length;
  const from = Math.min(start, limit);
  const base = {
    code,
    severity: "error" as const,
    message,
    span: span(ctx, from, Math.min(Math.max(end, from), limit)),
  };
  ctx.diagnostics.push(suggestion === undefined ? base : { ...base, suggestion });
}

/** The line at `index`. The parser only asks for indexes it got from `lines`, so this cannot fail. */
export function lineAt(ctx: Context, index: number): Line {
  const line = ctx.lines[index];
  if (line === undefined) throw new RangeError(`No line ${String(index)} in ${ctx.filename}`);
  return line;
}

/** Moves the cursor past the line containing `offset`. */
export function consumeThrough(ctx: Context, offset: number): void {
  ctx.cursor = Math.max(ctx.cursor, lineIndexAt(ctx.lines, offset) + 1);
}

/** End offset of the line containing `offset`. */
export function lineEndAt(ctx: Context, offset: number): number {
  return lineAt(ctx, lineIndexAt(ctx.lines, offset)).end;
}

/** End offset of the last consumed line, used as the end of a node's span. */
export function consumedEnd(ctx: Context): number {
  return ctx.cursor === 0 ? 0 : lineAt(ctx, ctx.cursor - 1).end;
}

/** True for a line holding only a `//` comment, which Whippet drops. */
export function isComment(ctx: Context, line: Line): boolean {
  return ctx.source.startsWith("//", line.contentStart);
}

/**
 * Finds the next line that carries structure, skipping blank lines and comments, without consuming it.
 * Returns `-1` at the end of the file.
 */
export function peekLine(ctx: Context): number {
  for (let i = ctx.cursor; i < ctx.lines.length; i++) {
    const line = lineAt(ctx, i);
    if (!line.blank && !isComment(ctx, line)) return i;
  }
  return -1;
}

/**
 * The indentation level of a structural line (two spaces per level), reporting tabs and odd widths once.
 */
export function levelOf(ctx: Context, index: number): number {
  const line = lineAt(ctx, index);
  if (!ctx.checkedIndent.has(index)) {
    ctx.checkedIndent.add(index);
    if (line.tabAt !== -1) {
      report(
        ctx,
        "WHIP1001",
        line.tabAt,
        line.tabAt + 1,
        "Tabs are not allowed for indentation.",
        "Indent with two spaces per level.",
      );
    } else if (line.indentWidth % 2 !== 0) {
      const lower = line.indentWidth - 1;
      report(
        ctx,
        "WHIP1002",
        line.start,
        line.contentStart,
        `This line is indented by ${String(line.indentWidth)} spaces, which is not a multiple of two.`,
        `Indent by ${String(lower)} or ${String(lower + 2)} spaces.`,
      );
    }
  }
  return Math.floor(line.indentWidth / 2);
}

/** Trims whitespace (including line breaks) from both ends of `[start, end)`. */
export function trimRange(source: string, start: number, end: number): [number, number] {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(source[s] ?? "")) s++;
  while (e > s && /\s/.test(source[e - 1] ?? "")) e--;
  return [s, e];
}

/** Reads `[A-Za-z_$][\w$]*` at `start`; returns its end, or `start` when there is none. */
export function readIdentifier(source: string, start: number): number {
  if (!/[A-Za-z_$]/.test(source[start] ?? "")) return start;
  let i = start + 1;
  while (/[\w$]/.test(source[i] ?? "")) i++;
  return i;
}

/** Skips spaces and tabs (not line breaks). */
export function skipSpaces(source: string, start: number, limit: number): number {
  let i = start;
  while (i < limit && (source[i] === " " || source[i] === "\t")) i++;
  return i;
}
