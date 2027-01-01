/**
 * Markdown that visitors write, such as comments, rendered at request time with the renderer `.md` files use
 * (decision 0871). Raw HTML is always shown as text, link and image URLs pass the template attribute allow list,
 * headings get prefixed ids so they cannot replace the page's own, and links are marked as user content.
 */
import { lex } from "../compiler/lexer";
import { renderBody } from "../compiler/markdown/render";
import { createSlugger } from "../compiler/markdown/slug";
import type { MarkdownState } from "../compiler/markdown/state";

/**
 * Options of {@link renderMarkdown}.
 *
 * @example
 * ```ts
 * const options: RenderMarkdownOptions = { idPrefix: "comment-7-" };
 * ```
 */
export interface RenderMarkdownOptions {
  /** Put before every heading id, so a heading named like an element of the page cannot clash. Default `"user-content-"`. */
  readonly idPrefix?: string;
  /** The `rel` of every link. Default `"nofollow ugc noopener"`; `""` leaves it out. */
  readonly rel?: string;
}

// Never matches: text from a visitor has no `::Name` directives, so nothing is a placeholder.
const NO_PLACEHOLDER = /(?!)(\d+)/g;
const LINK = '<a href="';

/**
 * Renders Markdown a visitor wrote to HTML that is safe to write with `@html`: GitHub-flavoured tables, task
 * lists, strikethrough and autolinks, with every piece of raw HTML shown as text and `javascript:` and other
 * unsafe URLs replaced by a link that goes nowhere.
 *
 * @example
 * ```ts
 * import { renderMarkdown } from "whippet-lang/content";
 *
 * renderMarkdown("**Hi** <script>alert(1)</script>");
 * // "<p><strong>Hi</strong> &lt;script&gt;alert(1)&lt;/script&gt;</p>\n"
 * ```
 */
export function renderMarkdown(text: string, options: RenderMarkdownOptions = {}): string {
  const source = text.replaceAll("\r\n", "\n");
  const state: MarkdownState = { source, filename: "markdown", lines: lex(source).lines, diagnostics: [] };
  const slug = createSlugger();
  const prefix = options.idPrefix ?? "user-content-";
  const { parts } = renderBody(
    state,
    { root: { text: source }, directives: new Map(), fences: [], placeholder: NO_PLACEHOLDER },
    { highlight: null, allowHtml: false, bodyOffset: 0, slug: (heading) => prefix + slug(heading) },
  );
  // Without directives every part is a string.
  const html = parts.filter((part) => typeof part === "string").join("");
  const rel = options.rel ?? "nofollow ugc noopener";
  // The renderer escapes every `<` of text, so this prefix only starts links it wrote itself.
  return rel === "" ? html : html.replaceAll(LINK, `<a rel="${rel.replace(/[^a-z ]/gi, "")}" href="`);
}
