/**
 * Markup: elements, component calls, text and directives, printed as entries in source order.
 */
import type { Span, ast } from "whippet-lang/compiler";
import { lineEndAt, lineIndexAt, lineStartAt, verbatim } from "../source";
import { printHead } from "./attributes";
import { entry, inlineCode, type Entry, type PrintContext } from "./context";
import { printTemplate } from "./template";

/**
 * Prints a block of markup nodes at `level`, appending entries to `out`.
 *
 * @example
 * ```ts
 * const out: Entry[] = [];
 * printMarkup(ctx, file.body, 0, out);
 * ```
 */
export function printMarkup(ctx: PrintContext, nodes: readonly ast.MarkupNode[], level: number, out: Entry[]): void {
  for (const node of nodes) printNode(ctx, node, level, out);
}

function start(node: { readonly span: Span }): number {
  return node.span.start.offset;
}

/** Offset of the `@word` line that opens a branch whose AST node has no span of its own. */
function branchStart(ctx: PrintContext, word: string, children: readonly ast.MarkupNode[], fallback: number): number {
  const first = children[0];
  if (first === undefined) return fallback;
  const at = ctx.source.text.lastIndexOf(word, start(first));
  return at === -1 ? fallback : at;
}

function printNode(ctx: PrintContext, node: ast.MarkupNode, level: number, out: Entry[]): void {
  switch (node.kind) {
    case "Element":
    case "ComponentCall":
      printElement(ctx, node, level, out);
      return;
    case "Text": {
      const text = printTemplate(ctx, node.content);
      out.push(entry(start(node), level, text === "" ? "|" : `| ${text}`));
      return;
    }
    case "RawHtml":
      out.push(entry(start(node), level, `@html ${inlineCode(ctx, node.expression)}`));
      return;
    case "If":
      node.branches.forEach((branch, i) => {
        const head =
          i === 0
            ? `@if ${inlineCode(ctx, branch.test ?? emptyTest(branch))}`
            : branch.test === null
              ? "@else"
              : `@else if ${inlineCode(ctx, branch.test)}`;
        out.push(entry(start(branch), level, head));
        printMarkup(ctx, branch.children, level + 1, out);
      });
      return;
    case "For": {
      const index = node.index === null ? "" : `, ${node.index}`;
      const key = node.key === null ? "" : ` key ${inlineCode(ctx, node.key)}`;
      const head = `@for ${inlineCode(ctx, node.item)}${index} in ${inlineCode(ctx, node.iterable)}${key}`;
      out.push(entry(start(node), level, head));
      printMarkup(ctx, node.children, level + 1, out);
      if (node.empty !== null) {
        out.push(entry(branchStart(ctx, "@empty", node.empty, start(node)), level, "@empty"));
        printMarkup(ctx, node.empty, level + 1, out);
      }
      return;
    }
    case "Await": {
      // Without `as` the value is the name itself (decision 0740).
      const value = inlineCode(ctx, node.value);
      const head = node.name === "" || node.name === value ? `@await ${value}` : `@await ${value} as ${node.name}`;
      out.push(entry(start(node), level, head));
      printMarkup(ctx, node.children, level + 1, out);
      if (node.pending !== null) {
        out.push(entry(branchStart(ctx, "@pending", node.pending, start(node)), level, "@pending"));
        printMarkup(ctx, node.pending, level + 1, out);
      }
      if (node.catch !== null) {
        const error = node.catch.error === null ? "" : ` ${node.catch.error}`;
        out.push(entry(branchStart(ctx, "@catch", node.catch.children, start(node)), level, `@catch${error}`));
        printMarkup(ctx, node.catch.children, level + 1, out);
      }
      return;
    }
    case "Match":
      printMatch(ctx, node, level, out);
      return;
    case "Let":
      out.push(entry(start(node), level, `@let ${node.name} = ${inlineCode(ctx, node.value)}`));
      return;
    case "Children":
      // `@children part.content` (decision 0690).
      out.push(
        entry(
          start(node),
          level,
          node.expression === undefined ? "@children" : `@children ${inlineCode(ctx, node.expression)}`,
        ),
      );
      return;
    case "Render":
      out.push(entry(start(node), level, `@render ${node.name}`));
      return;
    case "Doctype":
      out.push(entry(start(node), level, "@doctype"));
      return;
    case "WhippetHead":
      out.push(entry(start(node), level, "@whippetHead"));
      return;
    case "LocalComponent":
      out.push(entry(start(node), level, `@component ${node.name}(${verbatim(ctx.source, node.params)})`));
      printMarkup(ctx, node.children, level + 1, out);
      return;
    case "Markdown":
      printMarkdown(ctx, node, level, out);
  }
}

/**
 * `@markdown` blocks are printed verbatim (decision 0162): Markdown has its own meaning for indentation, line
 * breaks and blank lines (inside a code fence every blank line counts), so the block's lines are one entry
 * that keeps the text, indentation and blank lines as written. Only trailing spaces go.
 */
function printMarkdown(ctx: PrintContext, node: ast.MarkdownBlock, level: number, out: Entry[]): void {
  out.push(entry(start(node), level, "@markdown"));
  const { text, lineStarts } = ctx.source;
  const first = lineIndexAt(ctx.source, start(node)) + 1;
  const lines: string[] = [];
  for (let index = first; index < lineStarts.length; index++) {
    const lineStart = lineStarts[index] ?? text.length;
    if (lineStart > node.span.end.offset) break;
    lines.push(text.slice(lineStart, lineEndAt(ctx.source, lineStart)).trimEnd());
  }
  const blockStart = lineStarts[first];
  if (blockStart === undefined || lines.length === 0) return;
  out.push({ start: blockStart, level: level + 1, text: lines.join("\n"), absolute: true });
}

/** The first `@if` always has a test; this keeps the types honest without an assertion. */
function emptyTest(branch: ast.IfBranch): ast.Code {
  return { kind: "Code", code: "", span: branch.span, lineStarts: [] };
}

function printElement(ctx: PrintContext, node: ast.Element | ast.ComponentCall, level: number, out: Entry[]): void {
  const first = node.children[0];
  const inline = first?.kind === "Text" && first.source === "inline" ? first : null;
  const block = node.children.filter((child) => child.kind === "Text" && child.source === "block");
  const suffix = block.length > 0 ? "." : inline === null ? "" : ` ${printTemplate(ctx, inline.content)}`;
  out.push(entry(start(node), level, printHead(ctx, node, level, suffix)));
  for (const child of block) {
    if (child.kind !== "Text") continue;
    // Extra indentation inside a text block is text, so each line keeps the indentation it was written with.
    const lineStart = lineStartAt(ctx.source, start(child));
    const text = ctx.source.text.slice(lineStart, start(child)) + printTemplate(ctx, child.content);
    out.push({ start: lineStart, level: level + 1, text, absolute: true });
  }
  const rest = node.children.filter((child) => child !== inline && !block.includes(child));
  if (node.kind === "Element") {
    printMarkup(ctx, rest, level + 1, out);
    return;
  }
  // Default content and `@slot` blocks may interleave; print them in the order they were written.
  const items: (ast.MarkupNode | ast.Slot)[] = [...rest, ...node.slots].sort((a, b) => start(a) - start(b));
  for (const item of items) {
    if (item.kind === "Slot") {
      out.push(entry(start(item), level + 1, `@slot ${item.name}`));
      printMarkup(ctx, item.children, level + 2, out);
    } else printNode(ctx, item, level + 1, out);
  }
}

function printMatch(ctx: PrintContext, node: ast.Match, level: number, out: Entry[]): void {
  out.push(entry(start(node), level, `@match ${inlineCode(ctx, node.subject)}`));
  const arms = node.cases.map((arm) => ({
    start: start(arm),
    head: `@case ${inlineCode(ctx, arm.test)}`,
    children: arm.children,
  }));
  if (node.defaultCase !== null) {
    const at = branchStart(ctx, "@default", node.defaultCase, start(node));
    arms.push({ start: at, head: "@default", children: node.defaultCase });
  }
  arms.sort((a, b) => a.start - b.start);
  for (const arm of arms) {
    out.push(entry(arm.start, level + 1, arm.head));
    printMarkup(ctx, arm.children, level + 2, out);
  }
}
