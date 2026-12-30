/**
 * Element and component heads: `tag.class#id(attrs)`. Attributes are separated by one space. A list goes over
 * several lines, one attribute per line with the `)` on its own line, when it was written that way, when it holds
 * a comment or multi-line value, or when it does not fit in the print width (decision 0071).
 */
import type { ast } from "whippet-lang/compiler";
import { indent, inlineCode, width, type PrintContext } from "./context";
import { literalText, printTemplate } from "./template";

type Head = ast.Element | ast.ComponentCall;

/** Offsets of the `(` and `)` around an attribute list. */
export interface ListRange {
  readonly open: number;
  readonly close: number;
}

/** A `//` comment inside an attribute list, and whether it ends the line of the attribute before it. */
interface ListComment {
  readonly text: string;
  readonly trailing: boolean;
}

const SHORTHAND = /(?:[.#][\w-]+)*/y;

/** Offset just past the name and the `.class#id` shorthand. */
function headEnd(text: string, node: Head): number {
  const start = node.nameSpan.end.offset;
  if (node.kind === "ComponentCall") return start;
  SHORTHAND.lastIndex = start;
  SHORTHAND.exec(text);
  return SHORTHAND.lastIndex;
}

/** Skips whitespace and `//` comments, which is all that may sit between attributes. */
function skipGap(text: string, from: number): number {
  let i = from;
  for (;;) {
    while (/\s/.test(text[i] ?? "")) i++;
    if (!text.startsWith("//", i)) return i;
    const end = text.indexOf("\n", i);
    i = end === -1 ? text.length : end;
  }
}

/**
 * The parentheses of a node's attribute list, or `null` when it has none.
 *
 * @example
 * ```ts
 * // For `a.link(href="/") Home`:
 * attributeList(text, node); // { open: 6, close: 15 }
 * ```
 */
export function attributeList(text: string, node: Head): ListRange | null {
  const open = headEnd(text, node);
  if (text[open] !== "(") return null;
  const last = node.attributes[node.attributes.length - 1];
  return { open, close: skipGap(text, last === undefined ? open + 1 : last.span.end.offset) };
}

function quoted(ctx: PrintContext, template: ast.Template): string {
  // Double quotes unless the text itself holds one; quotes inside `{}` are code and never end the value.
  const quote = literalText(template).includes('"') ? "'" : '"';
  return `${quote}${printTemplate(ctx, template)}${quote}`;
}

function value(ctx: PrintContext, node: ast.Template | ast.Code): string {
  return node.kind === "Template" ? quoted(ctx, node) : `{${inlineCode(ctx, node)}}`;
}

/**
 * Prints one attribute in canonical form.
 *
 * @example
 * ```ts
 * // For `on:click.prevent={ save( ) }`:
 * printAttribute(ctx, node); // "on:click.prevent={save()}"
 * ```
 */
export function printAttribute(ctx: PrintContext, node: ast.AttributeNode): string {
  switch (node.kind) {
    case "Attribute":
      if (node.value === null) return node.name;
      // `{title}` is shorthand for `title={title}`; keep whichever the author wrote.
      if (ctx.source.text[node.span.start.offset] === "{") return `{${node.name}}`;
      return `${node.name}=${value(ctx, node.value)}`;
    case "Spread":
      return `{...${inlineCode(ctx, node.expression)}}`;
    case "ClassToggle":
      return `.${node.className}={${inlineCode(ctx, node.expression)}}`;
    case "StyleProperty":
      return `style:${node.property}=${value(ctx, node.value)}`;
    case "EventHandler":
      return `on:${[node.event, ...node.modifiers].join(".")}={${inlineCode(ctx, node.handler)}}`;
    case "Binding":
      return `bind:${node.property}={${inlineCode(ctx, node.target)}}`;
    case "Transition": {
      const prefix = node.direction === "both" ? "transition" : node.direction;
      return node.value === null ? `${prefix}:${node.name}` : `${prefix}:${node.name}=${value(ctx, node.value)}`;
    }
    case "Animate":
      return node.options === null ? `animate:${node.name}` : `animate:${node.name}={${inlineCode(ctx, node.options)}}`;
  }
}

/** The comments in `[from, to)`, which holds only whitespace and comments. */
function gapComments(text: string, from: number, to: number, afterAttribute: boolean): ListComment[] {
  const comments: ListComment[] = [];
  let i = from;
  for (;;) {
    while (i < to && /\s/.test(text[i] ?? "")) i++;
    if (i >= to || !text.startsWith("//", i)) return comments;
    const lineBreak = text.indexOf("\n", i);
    const end = Math.min(lineBreak === -1 ? text.length : lineBreak, to);
    const trailing = afterAttribute && !text.slice(from, i).includes("\n");
    comments.push({ text: text.slice(i, end).trimEnd(), trailing });
    i = end;
  }
}

/**
 * Prints a node's head: name, shorthand and attribute list, then `suffix` (the `.` of a text block or the inline
 * text). Later lines of the result carry their own indentation.
 *
 * @example
 * ```ts
 * printHead(ctx, node, 0, " Save"); // 'button(type="submit") Save'
 * ```
 */
export function printHead(ctx: PrintContext, node: Head, level: number, suffix: string): string {
  const text = ctx.source.text;
  const written = node.kind === "ComponentCall" ? node.name : text.slice(node.span.start.offset, headEnd(text, node));
  // A lone `.` is an empty `div` text block; without the dot nothing would be left to name the element.
  const head = written === "" ? "div" : written;
  const list = attributeList(text, node);
  if (list === null) return head + suffix;
  const attributes = node.attributes.map((attribute) => printAttribute(ctx, attribute));
  const starts = node.attributes.map((attribute) => attribute.span.start.offset);
  const ends = node.attributes.map((attribute) => attribute.span.end.offset);
  const gaps = [...starts, list.close].map((to, i) =>
    gapComments(text, i === 0 ? list.open + 1 : (ends[i - 1] ?? to), to, i > 0),
  );
  const hasComments = gaps.some((gap) => gap.length > 0);
  if (attributes.length === 0 && !hasComments) {
    // `div()` is `div`; a component call keeps its parentheses, which read as a call.
    return node.kind === "ComponentCall" ? `${head}()${suffix}` : head + suffix;
  }
  const oneLine = `${head}(${attributes.join(" ")})`;
  const writtenBroken = text.slice(list.open + 1, starts[0] ?? list.close).includes("\n");
  const tail = suffix.startsWith(".") ? suffix : "";
  const fits = width(indent(level) + oneLine + tail) <= ctx.printWidth;
  if (!writtenBroken && !hasComments && fits && !attributes.some((a) => a.includes("\n"))) return oneLine + suffix;

  const inner = indent(level + 1);
  const lines = [`${head}(`];
  const addComments = (comments: readonly ListComment[]): void => {
    for (const comment of comments) {
      // A trailing comment stays at the end of the line it was written on.
      if (comment.trailing) lines.push(`${lines.pop() ?? ""} ${comment.text}`);
      else lines.push(inner + comment.text);
    }
  };
  attributes.forEach((attribute, i) => {
    addComments(gaps[i] ?? []);
    lines.push(inner + attribute);
  });
  addComments(gaps[attributes.length] ?? []);
  lines.push(`${indent(level)})${suffix}`);
  return lines.join("\n");
}
