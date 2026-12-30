/**
 * Finds `::Name(attrs)` component directives in a Markdown body (decisions 0004 and 0141).
 *
 * A line starting with `::` at the current indentation is a directive, unless it is inside a fenced code
 * block. The lines indented two spaces deeper below it are its children: more Markdown, which may hold
 * directives of its own. Each directive is replaced by a placeholder paragraph, so the surrounding Markdown is
 * still parsed as one document and reference links keep working across directives.
 *
 * Attribute lists are parsed by the `.whip` attribute parser on the whole file, so the syntax is the same in
 * both languages and positions need no mapping.
 */
import type { AttributeNode } from "../ast";
import type { Span } from "../diagnostics";
import { lineIndexAt, spanAt, type Line } from "../lexer";
import { parseAttributes } from "../parse/attributes";
import { createContext, type Context } from "../parse/context";
import { closest } from "../parse/suggest";
import { report, type MarkdownState } from "./state";

/** Markdown text in which each directive has become a placeholder paragraph. */
export interface Region {
  readonly text: string;
}

/** One `::Name(attrs)` directive. */
export interface Directive {
  readonly name: string;
  readonly attributes: readonly AttributeNode[];
  /** The indented Markdown below the directive, or `null` when there is none. */
  readonly children: Region | null;
  readonly span: Span;
}

/** A fenced code block, kept so a highlighter failure can point at its fence. */
export interface Fence {
  /** Offset of the opening fence. */
  readonly offset: number;
  readonly end: number;
  readonly lang: string;
  readonly content: string;
}

/** Everything the scanner found in a body. */
export interface Scanned {
  readonly root: Region;
  /** Directives by placeholder number. */
  readonly directives: ReadonlyMap<number, Directive>;
  readonly fences: readonly Fence[];
  /** Matches a placeholder; group 1 is its number. Global, for splitting rendered HTML. */
  readonly placeholder: RegExp;
}

interface Scan {
  readonly state: MarkdownState;
  readonly attributes: Context;
  readonly imports: readonly string[];
  readonly prefix: string;
  readonly directives: Map<number, Directive>;
  readonly fences: Fence[];
}

interface OpenFence {
  readonly marker: string;
  readonly length: number;
  readonly indent: number;
  readonly offset: number;
  readonly lang: string;
  readonly content: string[];
}

const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const NAME = /[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/y;

/** A placeholder prefix that does not occur in the source, so a placeholder can never be confused with text. */
function placeholderPrefix(source: string): string {
  let n = 0;
  while (source.includes(`WHIPMD${String(n)}X`)) n++;
  return `WHIPMD${String(n)}X`;
}

/** The line's text with up to `base` columns of indentation removed. */
function strip(state: MarkdownState, line: Line, base: number): string {
  const { source } = state;
  let i = line.start;
  if (i === 0 && source.charCodeAt(0) === 0xfeff) i = 1;
  let width = 0;
  while (i < line.end && width < base && (source[i] === " " || source[i] === "\t")) {
    width += source[i] === "\t" ? 2 : 1;
    i++;
  }
  return source.slice(i, line.end);
}

function closesFence(text: string, fence: OpenFence): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text);
  const marker = match?.[1];
  return marker?.startsWith(fence.marker) === true && marker.length >= fence.length;
}

function openFence(text: string, line: Line): OpenFence | null {
  const match = FENCE_OPEN.exec(text);
  const marker = match?.[2];
  const info = match?.[3] ?? "";
  if (match === null || marker === undefined) return null;
  // A backtick fence's info string cannot contain a backtick; such a line is inline code instead.
  if (marker.startsWith("`") && info.includes("`")) return null;
  return {
    marker: marker[0] ?? "`",
    length: marker.length,
    indent: (match[1] ?? "").length,
    offset: line.contentStart,
    lang: info.trim().split(/\s+/)[0] ?? "",
    content: [],
  };
}

/**
 * Scans the body starting at line `bodyLine`.
 *
 * @example
 * ```ts
 * const { root, directives } = scanBody(state, 3, ["Callout"]);
 * ```
 */
export function scanBody(state: MarkdownState, bodyLine: number, imports: readonly string[]): Scanned {
  const scan: Scan = {
    state,
    attributes: createContext(state.source, state.filename, state.lines),
    imports,
    prefix: placeholderPrefix(state.source),
    directives: new Map(),
    fences: [],
  };
  const root = scanRegion(scan, bodyLine, state.lines.length, 0);
  state.diagnostics.push(...scan.attributes.diagnostics);
  return {
    root,
    directives: scan.directives,
    fences: scan.fences,
    placeholder: new RegExp(`${scan.prefix}(\\d+)X`, "g"),
  };
}

function scanRegion(scan: Scan, from: number, to: number, base: number): Region {
  const { state } = scan;
  const out: string[] = [];
  let fence: OpenFence | null = null;
  let i = from;
  while (i < to) {
    const line = state.lines[i];
    if (line === undefined) break;
    const text = strip(state, line, base);
    if (fence !== null) {
      out.push(text);
      if (closesFence(text, fence)) {
        scan.fences.push({ offset: fence.offset, end: line.end, lang: fence.lang, content: fence.content.join("\n") });
        fence = null;
      } else {
        fence.content.push(text.replace(new RegExp(`^ {0,${String(fence.indent)}}`), ""));
      }
      i++;
      continue;
    }
    fence = openFence(text, line);
    if (fence === null && isDirective(state, line, base)) {
      const { directive, next } = readDirective(scan, line, to, base);
      if (directive !== null) {
        const index = scan.directives.size;
        scan.directives.set(index, directive);
        // Blank lines around the placeholder make it a paragraph of its own, whatever surrounds it.
        out.push("", `${scan.prefix}${String(index)}X`, "");
      }
      i = next;
      continue;
    }
    out.push(text);
    i++;
  }
  return { text: out.join("\n") };
}

function isDirective(state: MarkdownState, line: Line, base: number): boolean {
  return (
    !line.blank && line.tabAt === -1 && line.indentWidth === base && state.source.startsWith("::", line.contentStart)
  );
}

/** Reads the directive on `line` and its indented children; `next` is the first line after both. */
function readDirective(
  scan: Scan,
  line: Line,
  to: number,
  base: number,
): { directive: Directive | null; next: number } {
  const { state } = scan;
  const { source, lines } = state;
  const start = line.contentStart;
  const lineIndex = lineIndexAt(lines, start);
  NAME.lastIndex = start + 2;
  const name = NAME.exec(source)?.[0];
  if (name === undefined) {
    report(
      state,
      "WHIP6003",
      start,
      line.end,
      "`::` must be followed by a component name.",
      'Write `::Name` or `::Name(attribute="value")`, with the name right after `::`.',
    );
    return { directive: null, next: lineIndex + 1 };
  }
  const nameEnd = start + 2 + name.length;
  let end = nameEnd;
  let attributes: readonly AttributeNode[] = [];
  if (source[end] === "(") {
    const list = parseAttributes(scan.attributes, end);
    attributes = list.attributes;
    end = list.end;
  }
  const lastLine = lineIndexAt(lines, Math.max(start, end - 1));
  const lastEnd = lines[lastLine]?.end ?? source.length;
  checkName(scan, name, start + 2, nameEnd);
  checkRest(state, end, lastEnd);
  checkAttributes(state, attributes);

  let next = lastLine + 1;
  let childEnd = next;
  while (next < to) {
    const child = lines[next];
    if (child === undefined) break;
    if (!child.blank && child.indentWidth < base + 2) break;
    next++;
    if (!child.blank) childEnd = next;
  }
  const children = childEnd > lastLine + 1 ? scanRegion(scan, lastLine + 1, childEnd, base + 2) : null;
  return {
    directive: { name, attributes, children, span: spanAt(lines, start, end) },
    next: childEnd,
  };
}

function checkName(scan: Scan, name: string, start: number, end: number): void {
  const { state, imports } = scan;
  if (!/^[A-Z]/.test(name)) {
    const capital = `${name[0]?.toUpperCase() ?? ""}${name.slice(1)}`;
    report(
      state,
      "WHIP6003",
      start,
      end,
      `\`${name}\` is not a component name: component names start with a capital letter.`,
      `Write \`::${capital}\` and import \`${capital}\` in the frontmatter.`,
    );
    return;
  }
  const root = name.split(".")[0] ?? name;
  if (imports.includes(root)) return;
  const near = closest(root, imports);
  report(
    state,
    "WHIP6004",
    start,
    start + root.length,
    `\`${root}\` is not imported.`,
    near === null
      ? `Import it in the frontmatter: \`imports:\` with \`${root}: ./${root}.whip\` indented below it.`
      : `Did you mean \`${near}\`?`,
  );
}

function checkRest(state: MarkdownState, from: number, to: number): void {
  const rest = state.source.slice(from, to);
  const offset = rest.search(/\S/);
  if (offset === -1) return;
  report(
    state,
    "WHIP6003",
    from + offset,
    to,
    "Unexpected text after the directive.",
    rest.trimStart().startsWith("(")
      ? "Remove the space before `(`."
      : "Put content on the lines below the directive, indented two spaces, to pass it as the component's children.",
  );
}

function checkAttributes(state: MarkdownState, attributes: readonly AttributeNode[]): void {
  const seen = new Set<string>();
  for (const attribute of attributes) {
    const { start, end } = attribute.span;
    if (attribute.kind === "Spread") continue;
    if (attribute.kind !== "Attribute") {
      report(
        state,
        "WHIP6005",
        start.offset,
        end.offset,
        "Directives pass props to a component; class toggles, `style:`, `on:` and `bind:` are not allowed here.",
        'Pass a plain prop such as `tone="warning"` and let the component decide how to render it.',
      );
      continue;
    }
    if (seen.has(attribute.name)) {
      report(
        state,
        "WHIP3001",
        start.offset,
        end.offset,
        `\`${attribute.name}\` is given twice.`,
        "Remove one of them.",
      );
    }
    seen.add(attribute.name);
  }
}
