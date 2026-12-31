/**
 * Renders Markdown to HTML at compile time with `Bun.markdown.render`, writing every element itself so that
 * nothing reaches the page unescaped by accident (decision 0143).
 *
 * `Bun.markdown` hands each callback already-rendered children and decoded text. Text is escaped here; raw
 * HTML is escaped too unless the file allows it. Link and image URLs pass the same scheme allow list as
 * template attributes. A directive placeholder is rendered where it appears, so headings inside a directive's
 * children get their ids and table-of-contents place in document order.
 */
import { decodeForCheck } from "../../server/entities";
import { escape } from "../../server/escape";
import { BLOCKED_URL, isSafeUrl } from "../../server/url";
import type { Directive, Fence, Region, Scanned } from "./directives";
import { markShortcodes, plainShortcodes, resolveShortcodes, unmarkShortcodes, type ShortcodeCursor } from "./emoji";
import { report, type MarkdownState } from "./state";

/**
 * Highlights code at compile time. Returns HTML, which is inserted as is.
 *
 * @example
 * ```ts
 * const highlight: Highlight = (code, lang) => shiki.codeToHtml(code, { lang, theme: "github-dark" });
 * compileMarkdown(source, { filename: "a.md", id: "a", highlight });
 * ```
 */
export type Highlight = (code: string, lang: string) => string;

/**
 * One heading, for the table of contents.
 *
 * @example
 * ```ts
 * const heading: MarkdownHeading = { depth: 2, text: "Install", id: "install" };
 * ```
 */
export interface MarkdownHeading {
  /** 1 for `#`, up to 6. */
  readonly depth: number;
  /** The heading's plain text. */
  readonly text: string;
  /** The `id` attribute the heading was given. */
  readonly id: string;
}

/** Static HTML, or a directive with its rendered children. */
export type Part = string | DirectivePart;

export interface DirectivePart {
  readonly directive: Directive;
  readonly children: readonly Part[] | null;
}

export interface RenderOptions {
  readonly highlight: Highlight | null;
  readonly allowHtml: boolean;
  /** Offset where the Markdown body starts, for diagnostics without a better position. */
  readonly bodyOffset: number;
  readonly slug: (text: string) => string;
  /** Turns `:shortcode:` into emoji (decision 0510), with the `markdown.emoji` option. */
  readonly emoji?: boolean;
}

interface Renderer {
  readonly state: MarkdownState;
  readonly scanned: Scanned;
  readonly options: RenderOptions;
  readonly headings: MarkdownHeading[];
  readonly rendered: Map<number, readonly Part[] | null>;
  /** Matches a whole text node that is a placeholder. */
  readonly exact: RegExp;
  words: number;
  /** Where the next unknown emoji shortcode of each name is searched for in the source. */
  readonly shortcodes: ShortcodeCursor;
}

/** Everything rendering produced. */
export interface Rendered {
  readonly parts: readonly Part[];
  readonly headings: readonly MarkdownHeading[];
  readonly words: number;
}

// Inline raw HTML reaches the text callback looking like text. When raw HTML is allowed, it is wrapped in
// these markers, kept escaped until the end, and unwrapped then. Markdown turns NUL into U+FFFD, and the text
// callback does too, so a marker never comes from the source.
const MARK = "\u0000";
// eslint-disable-next-line no-control-regex -- NUL is the marker, chosen because no source text contains it.
const MARKED = /\u0000([^\u0000]*)\u0000/g;
const INLINE_HTML =
  /^(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![A-Za-z][^>]*>|<!\[CDATA\[[\s\S]*?\]\]>)$/;
const COMMENT = /^<!--[\s\S]*?-->$/;
// eslint-disable-next-line no-control-regex -- NUL is the marker, see MARK.
const LEADING_COMMENTS = /^(?:\u0000[^\u0000]*\u0000\n)+/;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// Domain labels exclude `.`, so each `.` is matched in one way only: `[^.]+\.[^.]+` with `.` in both classes took
// quadratic time on `a@......` (decision 0201).
const EMAIL = /^[^\s@/:?#]+@[^\s@/:?#.]+(?:\.[^\s@/:?#.]+)+$/;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’_-]*/gu;

/** Undoes {@link escape}; the text callback is the only producer of what this reads. */
function unescape(html: string): string {
  return html
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

const unmark = (html: string): string => html.replaceAll(MARK, "");

/** Plain text of rendered inline HTML: raw HTML dropped, tags removed, escapes undone. */
function plainText(html: string): string {
  return unescape(plainShortcodes(html.replace(MARKED, "").replace(/<[^>]*>/g, "")));
}

const countWords = (text: string): number => text.match(WORD)?.length ?? 0;

/**
 * Renders the scanned body.
 *
 * @example
 * ```ts
 * const { parts, headings } = renderBody(state, scanned, { highlight: null, allowHtml: false, bodyOffset: 0, slug });
 * ```
 */
export function renderBody(state: MarkdownState, scanned: Scanned, options: RenderOptions): Rendered {
  const exact = new RegExp(`^${scanned.placeholder.source}$`);
  const renderer: Renderer = {
    state,
    scanned,
    options,
    headings: [],
    rendered: new Map(),
    exact,
    words: 0,
    shortcodes: new Map(),
  };
  const parts = renderRegion(renderer, scanned.root);
  return { parts, headings: renderer.headings, words: renderer.words };
}

function renderRegion(r: Renderer, region: Region): Part[] {
  const html = Bun.markdown.render(region.text, callbacks(r), {
    tables: true,
    strikethrough: true,
    tasklists: true,
    autolinks: true,
    // Without raw HTML, an HTML block is an ordinary paragraph whose text is escaped.
    noHtmlBlocks: !r.options.allowHtml,
  });
  const parts: Part[] = [];
  const pieces = html.split(r.scanned.placeholder);
  pieces.forEach((piece, index) => {
    if (index % 2 === 0) {
      // Without raw HTML, only comments are marked, and they are dropped.
      const marked = piece.replace(MARKED, (_, raw: string) => (r.options.allowHtml ? unescape(raw) : ""));
      const html = resolveShortcodes(marked, r.state, r.options.bodyOffset, r.shortcodes);
      if (html !== "") parts.push(html);
      return;
    }
    const n = Number(piece);
    const directive = r.scanned.directives.get(n);
    // The prefix is chosen so it never occurs in the source; every placeholder belongs to a directive.
    if (directive !== undefined) parts.push({ directive, children: childrenOf(r, n, directive) });
  });
  return parts;
}

/** A directive's rendered children, rendering them now unless the text callback already did. */
function childrenOf(r: Renderer, n: number, directive: Directive): readonly Part[] | null {
  const done = r.rendered.get(n);
  if (done !== undefined) return done;
  const children = directive.children === null ? null : renderRegion(r, directive.children);
  r.rendered.set(n, children);
  return children;
}

function placeholderNumber(r: Renderer, text: string): number | null {
  const match = r.exact.exec(text);
  return match === null ? null : Number(match[1]);
}

function callbacks(r: Renderer): Bun.markdown.RenderCallbacks {
  const { allowHtml } = r.options;
  return {
    text: (raw) => {
      const n = placeholderNumber(r, raw);
      if (n !== null) {
        const directive = r.scanned.directives.get(n);
        if (directive !== undefined) childrenOf(r, n, directive);
        return raw;
      }
      const text = raw.replaceAll(MARK, "�");
      // Comments are marked even without raw HTML, to be dropped at the end: they are notes for authors and
      // tools (`<!-- prettier-ignore -->`), never visible in HTML. Inside code, unmarking keeps them as text.
      if ((allowHtml && INLINE_HTML.test(text)) || COMMENT.test(text)) return `${MARK}${escape(text)}${MARK}`;
      r.words += countWords(text);
      return escape(r.options.emoji === true ? markShortcodes(text) : text);
    },
    paragraph: (children) => {
      if (placeholderNumber(r, children) !== null) return children;
      if (allowHtml) return `<p>${children}</p>\n`;
      // Comment lines at the start (`<!-- prettier-ignore -->`) go with their line break, and a paragraph
      // holding only comments goes entirely, instead of leaving an empty <p> behind.
      const content = children.replace(LEADING_COMMENTS, "");
      return content.replace(MARKED, "").trim() === "" ? "" : `<p>${content}</p>\n`;
    },
    heading: (children, { level }) => {
      const text = plainText(children).trim();
      const id = r.options.slug(text);
      r.headings.push({ depth: level, text, id });
      return `<h${String(level)} id="${escape(id)}">${children}</h${String(level)}>\n`;
    },
    blockquote: (children) => `<blockquote>\n${children}</blockquote>\n`,
    code: (children, meta) => codeBlock(r, unescape(unmarkShortcodes(unmark(children))), meta?.language ?? ""),
    codespan: (children) => `<code>${unmarkShortcodes(unmark(children))}</code>`,
    list: (children, { ordered, start }) => {
      if (!ordered) return `<ul>\n${children}</ul>\n`;
      return `<ol${start === undefined || start === 1 ? "" : ` start="${String(start)}"`}>\n${children}</ol>\n`;
    },
    listItem: (children, { checked }) => {
      const box = checked === undefined ? "" : `<input type="checkbox" disabled${checked ? " checked" : ""}> `;
      return `<li>${box}${children}</li>\n`;
    },
    hr: () => "<hr>\n",
    table: (children) => `<table>\n${children}</table>\n`,
    thead: (children) => `<thead>\n${children}</thead>\n`,
    tbody: (children) => `<tbody>\n${children}</tbody>\n`,
    tr: (children) => `<tr>\n${children}</tr>\n`,
    th: (children, meta) => cell("th", children, meta),
    td: (children, meta) => cell("td", children, meta),
    strong: (children) => `<strong>${children}</strong>`,
    emphasis: (children) => `<em>${children}</em>`,
    strikethrough: (children) => `<del>${children}</del>`,
    link: (children, { href, title }) => {
      const url = checkedUrl(r, autolinkTarget(href, plainText(children)));
      return `<a href="${escape(url)}"${titleAttr(title)}>${children}</a>`;
    },
    image: (children, { src, title }) => {
      const url = checkedUrl(r, src);
      return `<img src="${escape(url)}" alt="${escape(plainText(children))}"${titleAttr(title)}>`;
    },
    // Only called when raw HTML is allowed: otherwise HTML blocks are parsed as paragraphs.
    ...(allowHtml ? { html: (children: string) => unescape(unmark(children)) } : {}),
  };
}

// An `align` attribute rather than a `style`, so pages with a strict Content Security Policy keep alignment.
const cell = (tag: "th" | "td", children: string, meta?: Bun.markdown.CellMeta): string =>
  `<${tag}${meta?.align === undefined ? "" : ` align="${meta.align}"`}>${children}</${tag}>\n`;

const titleAttr = (title: string | undefined): string =>
  title === undefined || title === "" ? "" : ` title="${escape(title)}"`;

/** Autolinked `www.` addresses and e-mail addresses arrive without a scheme; give them the one GFM implies. */
function autolinkTarget(href: string, text: string): string {
  if (SCHEME.test(href) || href !== text) return href;
  if (EMAIL.test(href)) return `mailto:${href}`;
  return href.startsWith("www.") ? `http://${href}` : href;
}

/**
 * The URL to write, or {@link BLOCKED_URL} with a warning when its scheme is not allowed. `Bun.markdown` leaves
 * character references in URLs as written, so the check decodes them the way a browser would.
 */
function checkedUrl(r: Renderer, url: string): string {
  if (isSafeUrl(decodeForCheck(url))) return url;
  const { state, options } = r;
  const found = state.source.indexOf(url, options.bodyOffset);
  const start = found === -1 ? options.bodyOffset : found;
  report(
    state,
    "WHIP6007",
    start,
    found === -1 ? start : found + url.length,
    `The URL \`${url}\` uses a scheme that is not allowed, so it was replaced with a link that goes nowhere.`,
    "Use an http, https, mailto, tel or sms URL, or a relative path.",
    "warning",
  );
  return BLOCKED_URL;
}

function codeBlock(r: Renderer, code: string, lang: string): string {
  r.words -= countWords(code);
  const { highlight } = r.options;
  if (highlight !== null && lang !== "") {
    try {
      return highlight(code, lang);
    } catch (error) {
      const fence = findFence(r.scanned.fences, code, lang);
      const start = fence?.offset ?? r.options.bodyOffset;
      const reason = error instanceof Error ? error.message : String(error);
      report(
        r.state,
        "WHIP6006",
        start,
        fence?.end ?? start,
        `The highlighter failed on this \`${lang}\` code block, so it is shown without highlighting: ${reason}`,
        "Check the language name after the opening fence, or register the language with the highlighter.",
        "warning",
      );
    }
  }
  const className = lang === "" ? "" : ` class="language-${escape(lang)}"`;
  return `<pre><code${className}>${escape(code)}</code></pre>\n`;
}

function findFence(fences: readonly Fence[], code: string, lang: string): Fence | undefined {
  const content = code.replace(/\n$/, "");
  return (
    fences.find((fence) => fence.lang === lang && fence.content === content) ??
    fences.find((fence) => fence.lang === lang)
  );
}
