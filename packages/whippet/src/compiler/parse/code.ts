/**
 * Turning source ranges into `Code` nodes: dedenting multi-line code, mapping positions back to the
 * file, and validating the code with TypeScript's grammar through `ts.ts`.
 */
import type { Code } from "../ast";
import { logicalLineEnd, scanCode, type BracketMatch } from "./scan";
import { checkCode, type CodeKind } from "../ts";
import { lineEndAt, report, span, trimRange, type Context } from "./context";

/**
 * Builds a `Code` node for `[start, end)` without validating it. Lines after the first (and the first,
 * when it starts at the beginning of a line) lose their common indentation. In TypeScript, lines that
 * continue a string, template literal or comment are left untouched, because their whitespace is content.
 * `verbatim` text (a stylesheet) is dedented line by line without looking at its syntax.
 *
 * @example
 * ```ts
 * buildCode(ctx, 0, 9).code; // for "[\n  1,\n]": "[\n1,\n]"
 * ```
 */
export function buildCode(ctx: Context, start: number, end: number, verbatim = false): Code {
  const { source } = ctx;
  const firstAtLineStart = start === 0 || source[start - 1] === "\n";
  const lineBreak = source.indexOf("\n", start);
  if (lineBreak === -1 || lineBreak >= end) {
    // Code on one line, the usual case, gives what the general path below gives, without its arrays and scan.
    const line = source.slice(start, end);
    const removable = firstAtLineStart && line.trim() !== "" ? leadingSpace(line) : 0;
    return { kind: "Code", code: line.slice(removable), span: span(ctx, start, end), lineStarts: [start + removable] };
  }
  const raw = source.slice(start, end).split("\n");
  const offsets: number[] = [];
  let offset = start;
  for (const line of raw) {
    offsets.push(offset);
    offset += line.length + 1;
  }
  const codeBreaks = verbatim ? null : lineBreaksInCode(source, start, end);
  const dedents = (i: number): boolean => {
    if (i === 0) return firstAtLineStart;
    return codeBreaks === null || codeBreaks.has((offsets[i] ?? 0) - 1);
  };
  let common = Number.POSITIVE_INFINITY;
  raw.forEach((line, i) => {
    if (dedents(i) && line.trim() !== "") common = Math.min(common, leadingSpace(line));
  });
  if (common === Number.POSITIVE_INFINITY) common = 0;
  const lineStarts: number[] = [];
  const lines = raw.map((line, i) => {
    const removable = dedents(i) ? Math.min(common, leadingSpace(line)) : 0;
    lineStarts.push((offsets[i] ?? start) + removable);
    return line.slice(removable);
  });
  return { kind: "Code", code: lines.join("\n"), span: span(ctx, start, end), lineStarts };
}

/** Offsets of the line breaks in `[start, end)` that are code, not inside a string or comment. */
function lineBreaksInCode(source: string, start: number, end: number): Set<number> {
  const breaks = new Set<number>();
  scanCode(source, start, end, (i) => {
    if (source[i] === "\n") breaks.add(i);
    return false;
  });
  return breaks;
}

function leadingSpace(line: string): number {
  let n = 0;
  while (line[n] === " " || line[n] === "\t") n++;
  return n;
}

/**
 * Maps an offset inside `code.code` to an offset in the `.whip` source.
 *
 * @example
 * ```ts
 * sourceOffset(code, 0) === code.span.start.offset; // true
 * ```
 */
export function sourceOffset(code: Code, offset: number): number {
  let line = 0;
  let lineStart = 0;
  for (let i = 0; i < offset && i < code.code.length; i++) {
    if (code.code[i] === "\n") {
      line++;
      lineStart = i + 1;
    }
  }
  return (code.lineStarts[line] ?? code.span.start.offset) + (offset - lineStart);
}

const ROLE: Readonly<Record<CodeKind, string>> = {
  expression: "expression",
  statements: "code",
  type: "type",
  params: "parameter list",
  pattern: "loop variable",
};

/**
 * Builds a `Code` node for the trimmed range and validates it, reporting the first TypeScript problem
 * at its exact position. An empty range is reported as missing code.
 */
export function codeAt(ctx: Context, start: number, end: number, kind: CodeKind, validate = true): Code {
  const [s, e] = trimRange(ctx.source, start, end);
  const code = buildCode(ctx, s, e);
  if (validate) validateCode(ctx, code, kind);
  return code;
}

/** Validates a `Code` node and reports its first TypeScript problem at the exact source position. */
export function validateCode(ctx: Context, code: Code, kind: CodeKind): void {
  const at = code.span.start.offset;
  // The unclosed bracket was reported already; TypeScript would only repeat it less clearly.
  if (ctx.truncated.some(([from, to]) => at >= from && at <= to)) return;
  if (code.code.trim() === "") {
    // `@component Divider()` has an empty parameter list, which is fine.
    if (kind === "params") return;
    report(ctx, "WHIP2005", at, code.span.end.offset, `Expected ${article(ROLE[kind])} here.`);
    return;
  }
  for (const problem of checkCode(code.code, kind)) {
    const from = sourceOffset(code, problem.start);
    const to = sourceOffset(code, Math.max(problem.end, problem.start));
    const message = `This ${ROLE[kind]} is not valid TypeScript: ${withPeriod(problem.message)}`;
    if (problem.help === null) report(ctx, "WHIP2005", from, to, message);
    else report(ctx, "WHIP2005", from, to, message, withPeriod(problem.help));
  }
}

function article(word: string): string {
  return /^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`;
}

function withPeriod(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * Reports a bracket, string or comment that never closes. Returns the end of the line it started on,
 * which is where recovery continues.
 */
export function reportUnclosed(ctx: Context, at: number): number {
  const c = ctx.source[at] ?? "";
  const what =
    c === '"' || c === "'"
      ? ["string", c]
      : c === "`"
        ? ["template literal", "`"]
        : c === "/"
          ? ["comment", "*/"]
          : c === "$"
            ? ["`${`", "}"]
            : [`\`${c}\``, { "(": ")", "[": "]", "{": "}" }[c] ?? c];
  const [name, closer] = what;
  report(
    ctx,
    "WHIP1004",
    at,
    at + (c === "$" ? 2 : 1),
    `This ${name ?? ""} is never closed.`,
    `Close it with \`${closer ?? ""}\`.`,
  );
  return lineEndAt(ctx, at);
}

/**
 * The end of the code starting at `from`, continuing over lines while brackets are open. An unclosed
 * bracket is reported and the code is cut at the end of its first line.
 */
export function codeLineEnd(ctx: Context, from: number): BracketMatch {
  const result = logicalLineEnd(ctx.source, from);
  if (result.closed) return result;
  reportUnclosed(ctx, result.openAt);
  // Everything after an unclosed bracket would be swallowed; cutting at the first line lets the
  // following lines parse normally and report their own problems.
  const end = lineEndAt(ctx, from);
  ctx.truncated.push([from, end]);
  return { end, closed: false, openAt: result.openAt };
}
