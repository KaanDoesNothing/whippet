/**
 * Heading ids and the "On this page" list. Pages are written as plain `h2 Setup` lines, so the ids are added to
 * the rendered HTML at build time rather than asked of every page author. Only headings inside `<main>` count.
 */
import { decodeEntities } from "./markdown";

/** One entry of a page's table of contents. */
export interface TocEntry {
  readonly depth: 2 | 3;
  readonly id: string;
  readonly text: string;
}

const HEADING = /<h([23])(\s[^>]*)?>([\s\S]*?)<\/h\1>/g;

/**
 * A URL fragment for a heading: lowercase words joined by hyphens.
 *
 * @example
 * slug("Loading data with @route"); // "loading-data-with-route"
 */
export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section"
  );
}

const plain = (html: string) =>
  decodeEntities(html.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();

/** The part of the page that holds `<main>`, as start and end offsets, so headings in the chrome are skipped. */
function mainRange(html: string): [number, number] {
  const start = html.indexOf("<main");
  const end = html.indexOf("</main>");
  return start < 0 || end < 0 ? [0, 0] : [start, end];
}

/**
 * Gives every `h2` and `h3` in `<main>` an id (keeping ids a page set itself) and lists them.
 *
 * @example
 * const { html, toc } = addHeadingIds('<main><h2>Setup</h2></main>');
 * // html: '<main><h2 id="setup">Setup</h2></main>', toc: [{ depth: 2, id: "setup", text: "Setup" }]
 */
export function addHeadingIds(page: string): { html: string; toc: TocEntry[] } {
  const [start, end] = mainRange(page);
  const used = new Set<string>();
  const toc: TocEntry[] = [];
  const body = page
    .slice(start, end)
    .replace(HEADING, (_whole, level: string, attrs: string | undefined, inner: string) => {
      const text = plain(inner);
      const existing = /\sid="([^"]+)"/.exec(attrs ?? "")?.[1];
      let id = existing ?? slug(text);
      for (let n = 2; !existing && used.has(id); n++) id = `${slug(text)}-${String(n)}`;
      used.add(id);
      toc.push({ depth: level === "2" ? 2 : 3, id, text });
      const newAttrs = existing ? (attrs ?? "") : ` id="${id}"${attrs ?? ""}`;
      return `<h${level}${newAttrs}>${inner}</h${level}>`;
    });
  return { html: page.slice(0, start) + body + page.slice(end), toc };
}
