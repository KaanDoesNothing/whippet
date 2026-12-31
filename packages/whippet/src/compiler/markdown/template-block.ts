/**
 * `@markdown` blocks in `.whip` files (decision 0162). The Markdown is rendered at compile time, with the same
 * renderer and security rules as `.md` files (decision 0143). Each `{expr}` becomes a placeholder before
 * rendering, and the rendered HTML is split at the placeholders, so the module concatenates static HTML with
 * escaped values. A value is never parsed as Markdown or HTML.
 *
 * Placeholders are built from private-use characters that do not occur in the file, so text in the template
 * cannot forge one, and values are inserted after the split, so a value cannot either. Heading ids drop them,
 * because `slugify` keeps only letters, marks, digits and connector punctuation.
 *
 * A placeholder that lands inside a tag is an attribute value. Only `alt` and `title` may hold one (escaped like
 * any attribute); in a link or image URL or a code fence's language it is WHIP6008, because a value there could
 * change where a link goes or what the element is.
 */
import type { Code, MarkdownBlock, MarkupNode } from "../ast";
import type { Diagnostic } from "../diagnostics";
import type { Line } from "../lexer";
import { renderBody, type Highlight } from "./render";
import { createSlugger } from "./slug";
import { report, type MarkdownState } from "./state";

/** Static HTML and the expressions to escape between it, in order. */
export type MarkdownBlockParts = readonly (string | Code)[];

/** Rendered `@markdown` blocks of one file. */
export interface RenderedBlocks {
  readonly blocks: ReadonlyMap<MarkdownBlock, MarkdownBlockParts>;
  readonly diagnostics: readonly Diagnostic[];
}

/** Attributes whose value may come from an expression: text for people, never a URL or a class. */
const TEXT_ATTRIBUTES = new Set(["alt", "title"]);

/** Every `@markdown` block in `nodes`, depth first. */
export function markdownBlocks(nodes: readonly MarkupNode[], found: MarkdownBlock[] = []): MarkdownBlock[] {
  for (const node of nodes) {
    switch (node.kind) {
      case "Markdown":
        found.push(node);
        break;
      case "Element":
      case "LocalComponent":
        markdownBlocks(node.children, found);
        break;
      case "ComponentCall":
        markdownBlocks(node.children, found);
        for (const slot of node.slots) markdownBlocks(slot.children, found);
        break;
      case "If":
        for (const branch of node.branches) markdownBlocks(branch.children, found);
        break;
      case "For":
        markdownBlocks(node.children, found);
        if (node.empty !== null) markdownBlocks(node.empty, found);
        break;
      case "Await":
        markdownBlocks(node.children, found);
        if (node.pending !== null) markdownBlocks(node.pending, found);
        if (node.catch !== null) markdownBlocks(node.catch.children, found);
        break;
      case "Match":
        for (const matchCase of node.cases) markdownBlocks(matchCase.children, found);
        if (node.defaultCase !== null) markdownBlocks(node.defaultCase, found);
        break;
      default:
        break;
    }
  }
  return found;
}

/** Ten consecutive private-use digits and a delimiter, none of which occur in `source`. */
function placeholderAlphabet(source: string): { readonly open: string; readonly digits: string } {
  for (let base = 0xe000; base + 10 <= 0xf8ff; base += 11) {
    const chars = Array.from({ length: 11 }, (_, i) => String.fromCharCode(base + i));
    if (chars.every((char) => !source.includes(char))) return { open: chars[0] ?? "", digits: chars.slice(1).join("") };
  }
  // A file would need more than six thousand distinct private-use characters to get here.
  throw new Error("whippet: no free private-use characters for @markdown placeholders.");
}

// The digits are ASCII and the alphabet is single UTF-16 units from the Basic Multilingual Plane, so mapping
// character by character with `replace` is exact.
function encode(n: number, digits: string): string {
  return String(n).replace(/\d/g, (d) => digits[Number(d)] ?? "");
}

function decode(text: string, digits: string): number {
  return Number(text.replace(/./gu, (char) => String(digits.indexOf(char))));
}

/** Whether `index` in `html` lies inside a tag, and the attribute it is in, if any. */
function tagContext(html: string, index: number): { readonly inTag: boolean; readonly attribute: string | null } {
  const open = html.lastIndexOf("<", index);
  if (open <= html.lastIndexOf(">", index)) return { inTag: false, attribute: null };
  const attribute = /([^\s"'=<>/]+)="[^"]*$/.exec(html.slice(open, index));
  return { inTag: true, attribute: attribute?.[1] ?? null };
}

function renderBlock(block: MarkdownBlock, state: MarkdownState, highlight: Highlight | null): MarkdownBlockParts {
  const { open, digits } = placeholderAlphabet(state.source);
  const codes: Code[] = [];
  const text = block.content.parts
    .map((part) => {
      if (typeof part === "string") return part;
      codes.push(part);
      return `${open}${encode(codes.length - 1, digits)}${open}`;
    })
    .join("");
  const scanned = {
    root: { text },
    directives: new Map(),
    fences: [],
    // No directives in templates: a pattern that never matches, with the group `renderBody` expects.
    placeholder: /(?!)(\d)/g,
  };
  const pattern = new RegExp(`${open}([${digits}]+)${open}`, "g");
  const slugger = createSlugger();
  const rendered = renderBody(state, scanned, {
    highlight,
    allowHtml: false,
    bodyOffset: block.span.start.offset,
    // A heading's id comes from its static text, so `# Hello {name}` is `hello`, the same for every visitor.
    slug: (heading) => slugger(heading.replace(pattern, "").trim()),
  });
  // Without directives, every part is a string.
  const html = rendered.parts.filter((part) => typeof part === "string").join("");
  const parts: (string | Code)[] = [];
  const seen = new Map<number, number>();
  // One problem per expression: an autolink puts its URL both in `href` and in the text.
  const problems = new Map<number, string>();
  let last = 0;
  for (const match of html.matchAll(pattern)) {
    const n = decode(match[1] ?? "", digits);
    const code = codes[n];
    if (code === undefined) continue;
    seen.set(n, (seen.get(n) ?? 0) + 1);
    const { inTag, attribute } = tagContext(html, match.index);
    if (inTag && (attribute === null || !TEXT_ATTRIBUTES.has(attribute)) && !problems.has(n)) {
      problems.set(n, attribute === "href" || attribute === "src" ? "a link or image URL" : "this position");
    }
    parts.push(html.slice(last, match.index), code);
    last = match.index + match[0].length;
  }
  parts.push(html.slice(last));
  codes.forEach((code, n) => {
    const where = problems.get(n) ?? (seen.get(n) === 1 ? null : "this position");
    if (where !== null) misplaced(state, code, where);
  });
  return parts.filter((part) => part !== "");
}

function misplaced(state: MarkdownState, code: Code, where: string): void {
  report(
    state,
    "WHIP6008",
    code.span.start.offset - 1,
    code.span.end.offset + 1,
    `An expression cannot be used in ${where} of a \`@markdown\` block.`,
    where === "a link or image URL"
      ? "Write the link as an element outside the block, as in `a(href={url}) text`, where URLs are checked."
      : "Move the value into the text of the block, or render this part with elements outside the block.",
  );
}

/**
 * Renders every `@markdown` block of a parsed file. Diagnostics use the file's own positions.
 *
 * @example
 * ```ts
 * const { blocks, diagnostics } = renderMarkdownBlocks(file.body, source, "Hello.whip", lines, null);
 * ```
 */
export function renderMarkdownBlocks(
  body: readonly MarkupNode[],
  source: string,
  filename: string,
  lines: readonly Line[],
  highlight: Highlight | null,
): RenderedBlocks {
  const state: MarkdownState = { source, filename, lines, diagnostics: [] };
  const blocks = new Map<MarkdownBlock, MarkdownBlockParts>();
  for (const block of markdownBlocks(body)) blocks.set(block, renderBlock(block, state, highlight));
  return { blocks, diagnostics: state.diagnostics };
}
