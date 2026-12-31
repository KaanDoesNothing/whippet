/**
 * Elements and component calls: `tag.class#id(attrs) text`, `Name(attrs)`, and `tag.` text blocks.
 * The opening parenthesis must touch the name: `p (note)` is a paragraph with text.
 */
import type { AttributeNode, Code, ComponentCall, Element, MarkupNode, Slot, Text } from "../ast";
import { codeAt } from "./code";
import { matchBracket } from "./scan";
import { parseAttributes } from "./attributes";
import { eachLine, parseBlock, parseNode, trimEnd } from "./block";
import { consumeThrough, consumedEnd, lineAt, lineEndAt, readIdentifier, report, span, type Context } from "./context";
import { parseSlot } from "./directives";
import { readTemplate } from "./template";

const TAG = /[A-Za-z0-9-]/;
const SHORTHAND = /[\w-]/;

interface Head {
  readonly name: string;
  readonly nameStart: number;
  readonly nameEnd: number;
  readonly component: boolean;
  /** `{expr}`: a tag chosen when the server renders (decision 0673). */
  readonly tag?: Code;
}

/** Parses an element or component call starting on line `index`, with its children. */
export function parseElement(ctx: Context, index: number, level: number): MarkupNode | null {
  const { source } = ctx;
  const line = lineAt(ctx, index);
  const head = readHead(ctx, line.contentStart, line.end);
  if (head === null) {
    const c = source[line.contentStart] ?? "";
    report(
      ctx,
      "WHIP2003",
      line.contentStart,
      line.end,
      `A line cannot start with \`${c}\`.`,
      c === "<"
        ? `Write text and literal HTML after a pipe: \`| ${source.slice(line.contentStart, line.end)}\`.`
        : "Start the line with an element name, `.class`, `#id`, a component name, `|` for text, or a directive.",
    );
    ctx.cursor = index + 1;
    parseBlock(ctx, level + 1);
    return null;
  }

  let i = head.nameEnd;
  const classes: string[] = [];
  let id: string | null = null;
  let textBlock = false;
  while (source[i] === "." || source[i] === "#") {
    const marker = source[i];
    if (marker === "." && isLineRest(source, i + 1, line.end)) {
      textBlock = true;
      i = line.end;
      break;
    }
    let end = i + 1;
    while (end < line.end && SHORTHAND.test(source[end] ?? "")) end++;
    const value = source.slice(i + 1, end);
    if (value === "") {
      report(
        ctx,
        "WHIP2003",
        i,
        i + 1,
        marker === "." ? "Expected a class name after `.`." : "Expected an id after `#`.",
        marker === "."
          ? "End the line with `.` to start a text block, or put a space before inline text."
          : "Write the id right after `#`, as in `#main`.",
      );
    } else if (head.component) {
      report(
        ctx,
        "WHIP2003",
        i,
        end,
        `A component call cannot take \`${marker}${value}\` shorthand.`,
        marker === "." ? `Pass the class as an attribute: \`class="${value}"\`.` : `Pass \`id="${value}"\`.`,
      );
    } else if (marker === "#" && id !== null) {
      report(ctx, "WHIP2003", i, end, "An element can only have one id.", "Remove one of the `#id` parts.");
    } else if (marker === "#") id = value;
    else classes.push(value);
    i = Math.max(end, i + 1);
  }

  let attributes: AttributeNode[] = [];
  let lineEnd = line.end;
  if (!textBlock && source[i] === "(") {
    const list = parseAttributes(ctx, i);
    attributes = list.attributes;
    i = list.end;
    lineEnd = lineEndAt(ctx, Math.max(i - 1, line.start));
    if (source[i] === "." && isLineRest(source, i + 1, lineEnd)) {
      textBlock = true;
      i = lineEnd;
    }
  }

  const children: MarkupNode[] = [];
  if (i < lineEnd) {
    if (source[i] !== " " && source[i] !== "\t") {
      report(
        ctx,
        "WHIP2003",
        i,
        i + 1,
        `Unexpected \`${source[i] ?? ""}\` after \`${head.name}\`.`,
        `Put a space before inline text, as in \`${head.name} text\`.`,
      );
    } else i++;
    const end = trimEnd(source, i, lineEnd);
    if (end > i) {
      const { template } = readTemplate(ctx, i, end, null);
      children.push({ kind: "Text", source: "inline", content: template, span: span(ctx, i, end) });
    }
  }
  consumeThrough(ctx, Math.max(line.start, Math.min(i, lineEnd)));

  const nameSpan = span(ctx, head.nameStart, head.nameEnd);
  if (head.component) {
    const slots: Slot[] = [];
    if (textBlock) children.push(...parseTextBlock(ctx, level));
    else collectComponentChildren(ctx, level, children, slots);
    return {
      kind: "ComponentCall",
      name: head.name,
      nameSpan,
      attributes,
      children,
      slots,
      span: span(ctx, line.contentStart, consumedEnd(ctx)),
    } satisfies ComponentCall;
  }
  children.push(...(textBlock ? parseTextBlock(ctx, level) : parseBlock(ctx, level + 1)));
  return {
    kind: "Element",
    name: head.name,
    nameSpan,
    classes,
    id,
    attributes,
    children,
    span: span(ctx, line.contentStart, consumedEnd(ctx)),
    ...(head.tag === undefined ? {} : { tag: head.tag }),
  } satisfies Element;
}

function readHead(ctx: Context, start: number, lineEnd: number): Head | null {
  const { source } = ctx;
  const c = source[start] ?? "";
  if (c === "{") return dynamicHead(ctx, start, lineEnd);
  if (c === "." || c === "#") return { name: "div", nameStart: start, nameEnd: start, component: false };
  if (/[a-z]/.test(c)) {
    let end = start + 1;
    while (TAG.test(source[end] ?? "")) end++;
    return { name: source.slice(start, end), nameStart: start, nameEnd: end, component: false };
  }
  if (/[A-Z]/.test(c)) {
    const end = readIdentifier(source, start);
    return { name: source.slice(start, end), nameStart: start, nameEnd: end, component: true };
  }
  return null;
}

/**
 * `{expr}` at the start of a line: an element whose tag is the value of `expr` (decision 0673), as in
 * `{as}(class="btn")`. A brace that is never closed, or holds nothing, is not an element.
 */
function dynamicHead(ctx: Context, start: number, lineEnd: number): Head | null {
  const match = matchBracket(ctx.source, start, lineEnd);
  if (!match.closed || ctx.source.slice(start + 1, match.end - 1).trim() === "") return null;
  const tag = codeAt(ctx, start + 1, match.end - 1, "expression");
  return { name: "div", nameStart: start, nameEnd: match.end, component: false, tag };
}

function isLineRest(source: string, from: number, end: number): boolean {
  return source.slice(from, end).trim() === "";
}

function collectComponentChildren(ctx: Context, level: number, children: MarkupNode[], slots: Slot[]): void {
  eachLine(ctx, level + 1, (index, lineLevel) => {
    const line = lineAt(ctx, index);
    if (/^@slot\b/.test(ctx.source.slice(line.contentStart, line.contentStart + 6))) {
      slots.push(parseSlot(ctx, index, lineLevel));
      return;
    }
    const node = parseNode(ctx, index, lineLevel);
    if (node !== null) children.push(node);
  });
}

/**
 * The lines of a `tag.` text block: everything indented deeper than the element. Lines are literal
 * text with interpolation, so `//` here is text, not a comment (decision 0011).
 */
function parseTextBlock(ctx: Context, level: number): Text[] {
  const texts: Text[] = [];
  const base = (level + 1) * 2;
  for (let i = ctx.cursor; i < ctx.lines.length; i++) {
    const line = lineAt(ctx, i);
    if (line.blank) continue;
    if (line.indentWidth <= level * 2) break;
    const start = Math.min(line.start + base, line.contentStart);
    const end = trimEnd(ctx.source, start, line.end);
    const { template } = readTemplate(ctx, start, end, null);
    texts.push({ kind: "Text", source: "block", content: template, span: span(ctx, start, end) });
    ctx.cursor = i + 1;
  }
  return texts;
}
