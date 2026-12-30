/**
 * `@markdown` blocks (decisions 0004 and 0162): the indented lines below the directive are Markdown with `{expr}`
 * interpolation. They are read exactly like a `tag.` text block (decision 0011), except that blank lines are kept,
 * because they separate Markdown paragraphs, and lines are joined with line breaks instead of spaces.
 */
import type { Code, MarkdownBlock } from "../ast";
import { trimEnd } from "./block";
import { lineAt, report, span, trimRange, type Context } from "./context";
import type { DirectiveHead } from "./directives";
import { readTemplate } from "./template";

/**
 * Parses the lines of the `@markdown` block whose directive is `head`, at `level`. The cursor is on the line
 * after the directive.
 *
 * @example
 * ```ts
 * const node = parseMarkdownBlock(ctx, head, 0); // { kind: "Markdown", content, span }
 * ```
 */
export function parseMarkdownBlock(ctx: Context, head: DirectiveHead, level: number): MarkdownBlock {
  const [argStart, argEnd] = trimRange(ctx.source, head.argStart, head.lineEnd);
  if (argStart < argEnd) {
    report(
      ctx,
      "WHIP2011",
      argStart,
      argEnd,
      "`@markdown` takes no argument; its Markdown goes on the indented lines below it.",
      "Move the text to the next line and indent it by two more spaces.",
    );
  }
  const base = (level + 1) * 2;
  const parts: (string | Code)[] = [];
  let blanks = 0;
  let end = head.lineEnd;
  for (let i = ctx.cursor; i < ctx.lines.length; i++) {
    const line = lineAt(ctx, i);
    if (line.blank) {
      blanks += 1;
      continue;
    }
    if (line.indentWidth <= level * 2) break;
    if (parts.length > 0) parts.push("\n".repeat(blanks + 1));
    blanks = 0;
    const start = Math.min(line.start + base, line.contentStart);
    const lineEnd = trimEnd(ctx.source, start, line.end);
    const { template } = readTemplate(ctx, start, lineEnd, null);
    // A line of only spaces beyond the block's indentation still separates nothing; keep it as an empty line.
    parts.push(...(template.parts.length === 0 ? [""] : template.parts));
    end = lineEnd;
    ctx.cursor = i + 1;
  }
  if (parts.length === 0) {
    report(
      ctx,
      "WHIP2010",
      head.start,
      head.lineEnd,
      "`@markdown` needs Markdown on the indented lines below it.",
      "Indent the Markdown by two more spaces than `@markdown`, or remove the directive.",
    );
  }
  const content = { kind: "Template" as const, parts: mergeStrings(parts), span: span(ctx, head.lineEnd, end) };
  return { kind: "Markdown", content, span: span(ctx, head.start, end) };
}

/** Joins adjacent strings, so the template alternates text and code as other templates do. */
function mergeStrings(parts: readonly (string | Code)[]): (string | Code)[] {
  const merged: (string | Code)[] = [];
  for (const part of parts) {
    const last = merged.at(-1);
    if (typeof part === "string" && typeof last === "string") merged[merged.length - 1] = last + part;
    else if (part !== "") merged.push(part);
  }
  return merged;
}
