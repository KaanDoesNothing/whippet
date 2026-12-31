/**
 * What the cursor is on, for completion: a directive, an element name, an attribute name, a section keyword or
 * embedded code. Decided from the line text and the syntax tree, which the parser builds even for a file that is
 * half typed.
 */
import { mapSourceOffset, type ShadowMapping, type Span, type ast } from "./whippet";

/** Where completion runs and what it replaces. `start` is the offset of the word being typed. */
export type CompletionContext =
  | { readonly kind: "directive"; readonly start: number; readonly topLevel: boolean }
  | { readonly kind: "element"; readonly start: number }
  | {
      readonly kind: "attribute";
      readonly start: number;
      /** The element or component name; `div` for `.card(`. */
      readonly tag: string;
      /** Offset of the head's first character, where a component call's name starts. */
      readonly headStart: number;
    }
  | { readonly kind: "section"; readonly start: number; readonly section: "server" | "client" | "route" | "props" }
  | { readonly kind: "code" }
  | { readonly kind: "none" };

const HEAD = /^([A-Za-z][\w-]*)?((?:[.#][\w-]+)*)\(/;
const WORD = /[\w:.@-]*$/;
// How far up an attribute list that spans lines is looked for.
const MAX_HEAD_LINES = 30;

function lineStartAt(source: string, offset: number): number {
  return source.lastIndexOf("\n", offset - 1) + 1;
}

function contains(span: Span, offset: number): boolean {
  return span.start.offset <= offset && offset <= span.end.offset;
}

/** Whether `offset` is on a later line of a text block or `@markdown` block, which hold prose. */
function inProse(nodes: readonly ast.MarkupNode[], offset: number): boolean {
  for (const node of nodes) {
    if (!contains(node.span, offset)) continue;
    if (
      (node.kind === "Text" && node.content.parts.length > 0 && node.source === "block") ||
      node.kind === "Markdown"
    ) {
      return offset > node.content.span.start.offset;
    }
    if (node.kind === "Element" || node.kind === "ComponentCall" || node.kind === "LocalComponent") {
      if (inProse(node.children, offset)) return true;
    }
    if (node.kind === "ComponentCall" && node.slots.some((slot) => inProse(slot.children, offset))) return true;
    if (node.kind === "If" && node.branches.some((branch) => inProse(branch.children, offset))) return true;
    if (node.kind === "For" && (inProse(node.children, offset) || inProse(node.empty ?? [], offset))) return true;
    if (node.kind === "Await") {
      const branches = [node.children, node.pending ?? [], node.catch?.children ?? []];
      if (branches.some((branch) => inProse(branch, offset))) return true;
    }
    if (node.kind === "Match") {
      if (node.cases.some((c) => inProse(c.children, offset)) || inProse(node.defaultCase ?? [], offset)) return true;
    }
  }
  return false;
}

function section(file: ast.File, offset: number): "server" | "client" | "route" | "props" | "other" | null {
  if (file.server !== null && contains(file.server.span, offset)) return "server";
  if (file.client !== null && contains(file.client.span, offset)) return "client";
  if (file.route !== null && contains(file.route.span, offset)) return "route";
  if (file.props !== null && contains(file.props.span, offset)) return "props";
  if (file.style !== null && contains(file.style.span, offset)) return "other";
  if (file.imports.some((node) => contains(node.span, offset))) return "other";
  return null;
}

/**
 * Scans `source` from `from` to `to` and returns the paren depth left open, or -1 when the cursor ends inside a
 * quoted value or a `{...}` expression, where attribute names cannot go.
 */
function openDepth(source: string, from: number, to: number): number {
  let depth = 1;
  let braces = 0;
  let quote: string | null = null;
  for (let i = from; i < to; i++) {
    const char = source.charAt(i);
    if (quote !== null) {
      if (char === "\\") i++;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{") braces++;
    else if (char === "}") braces--;
    else if (braces === 0 && char === "(") depth++;
    else if (braces === 0 && char === ")") depth--;
    if (depth === 0) return 0;
  }
  return quote !== null || braces > 0 ? -1 : depth;
}

/** The element head whose attribute list holds `offset`, looking up over lines of a multi-line list. */
function attributeHead(source: string, offset: number): { tag: string; headStart: number } | null {
  let lineStart = lineStartAt(source, offset);
  for (let lines = 0; lines < MAX_HEAD_LINES; lines++) {
    const indent = /^ */.exec(source.slice(lineStart))?.[0].length ?? 0;
    const contentStart = lineStart + indent;
    const head = HEAD.exec(source.slice(contentStart, offset));
    if (head !== null) {
      const depth = openDepth(source, contentStart + head[0].length, offset);
      if (depth > 0) return { tag: head[1] ?? "div", headStart: contentStart };
      if (depth < 0 || lines === 0) return null;
    }
    if (lineStart === 0) return null;
    lineStart = lineStartAt(source, lineStart - 1);
  }
  return null;
}

/**
 * Works out what completion should offer at `offset`.
 *
 * @example
 * ```ts
 * completionContext(file, source, mappings, source.indexOf("(") + 1); // { kind: "attribute", tag: "input", ... }
 * ```
 */
export function completionContext(
  file: ast.File,
  source: string,
  mappings: readonly ShadowMapping[],
  offset: number,
): CompletionContext {
  const lineStart = lineStartAt(source, offset);
  const prefix = source.slice(lineStart, offset);
  const start = offset - (WORD.exec(prefix)?.[0].length ?? 0);
  const mapped = mapSourceOffset(mappings, offset);
  // A mapping that began on an earlier line is code continued from there, such as a multi-line `@let` value.
  const continued = mapped !== null && mapped.mapping.sourceStart < lineStart;
  const bareWord = /^\s*[A-Za-z]*$/.test(prefix);

  if (inProse(file.body, offset)) return { kind: "none" };
  const inSection = section(file, offset);
  if (inSection !== null) {
    if (mapped !== null) return { kind: "code" };
    if (inSection !== "other" && bareWord && /^\s+/.test(prefix)) {
      return { kind: "section", start: offset - (/[A-Za-z]*$/.exec(prefix)?.[0].length ?? 0), section: inSection };
    }
    return { kind: "none" };
  }
  if (/^\s*@[\w-]*$/.test(prefix)) {
    return { kind: "directive", start: lineStart + prefix.indexOf("@"), topLevel: !prefix.startsWith(" ") };
  }
  if (!continued) {
    const head = attributeHead(source, offset);
    const before = source.charAt(start - 1);
    if (head !== null && (before === "(" || /\s/.test(before))) {
      return { kind: "attribute", start, tag: head.tag, headStart: head.headStart };
    }
    if (/^\s*[A-Za-z][\w-]*$|^\s*$/.test(prefix)) return { kind: "element", start };
  }
  return mapped === null ? { kind: "none" } : { kind: "code" };
}
