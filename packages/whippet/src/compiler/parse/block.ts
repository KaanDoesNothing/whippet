/**
 * Indentation structure: a block is the run of lines indented one level deeper than their parent.
 * This module walks blocks and dispatches each line to the parser for what it starts with.
 */
import type { MarkupNode, Text } from "../ast";
import { lineAt, levelOf, peekLine, report, span, type Context } from "./context";
import { parseDirective } from "./directives";
import { parseElement } from "./element";
import { readTemplate } from "./template";

/**
 * Calls `visit` for each structural line of the block at `level`, with the cursor on that line.
 * Lines indented deeper than any parent allows are reported and still parsed, so their own errors show.
 */
export function eachLine(ctx: Context, level: number, visit: (index: number, lineLevel: number) => void): void {
  for (;;) {
    const index = peekLine(ctx);
    if (index === -1) return;
    const lineLevel = levelOf(ctx, index);
    if (lineLevel < level) return;
    if (lineLevel > level) {
      const line = lineAt(ctx, index);
      report(
        ctx,
        "WHIP1003",
        line.start,
        line.contentStart,
        "This line is indented deeper than its parent allows.",
        `Indent it by ${String(level * 2)} spaces, or put it under an element.`,
      );
    }
    ctx.cursor = index;
    visit(index, lineLevel);
    // Every visitor consumes its line; this guarantees progress even if one did not.
    if (ctx.cursor <= index) ctx.cursor = index + 1;
  }
}

/** Parses the markup block at `level`. */
export function parseBlock(ctx: Context, level: number): MarkupNode[] {
  const nodes: MarkupNode[] = [];
  eachLine(ctx, level, (index, lineLevel) => {
    const node = parseNode(ctx, index, lineLevel);
    if (node !== null) nodes.push(node);
  });
  return nodes;
}

/** Parses the construct on line `index`, including its indented children. */
export function parseNode(ctx: Context, index: number, level: number): MarkupNode | null {
  const line = lineAt(ctx, index);
  const c = ctx.source[line.contentStart];
  if (c === "@") return parseDirective(ctx, index, level);
  markMarkup(ctx, level);
  if (c === "|") return parsePipe(ctx, index, level);
  return parseElement(ctx, index, level);
}

/** The section order ends where markup begins. */
export function markMarkup(ctx: Context, level: number): void {
  if (level === 0) ctx.phase = Math.max(ctx.phase, MARKUP_PHASE);
}

/** Phase number of the markup, after every section. */
export const MARKUP_PHASE = 6;

/** `| text`: one line of text. */
function parsePipe(ctx: Context, index: number, level: number): Text {
  const line = lineAt(ctx, index);
  let start = line.contentStart + 1;
  if (ctx.source[start] === " ") start++;
  ctx.cursor = index + 1;
  const { template } = readTemplate(ctx, start, trimEnd(ctx.source, start, line.end), null);
  rejectChildren(ctx, level, "A `|` text line");
  return { kind: "Text", source: "pipe", content: template, span: span(ctx, line.contentStart, line.end) };
}

/** End of `[start, end)` without trailing spaces. */
export function trimEnd(source: string, start: number, end: number): number {
  let e = end;
  while (e > start && (source[e - 1] === " " || source[e - 1] === "\t")) e--;
  return e;
}

/**
 * Reports indented lines under a construct that takes none, then parses them anyway so their own
 * errors are reported and the cursor moves past them.
 */
export function rejectChildren(ctx: Context, level: number, what: string): void {
  const index = peekLine(ctx);
  if (index === -1 || levelOf(ctx, index) <= level) return;
  const line = lineAt(ctx, index);
  report(
    ctx,
    "WHIP1003",
    line.start,
    line.contentStart,
    `${what} cannot have indented content.`,
    "Remove the indentation, or move these lines under an element.",
  );
  for (let next = index; next !== -1 && levelOf(ctx, next) > level; next = peekLine(ctx)) {
    parseBlock(ctx, levelOf(ctx, next));
  }
}
