/**
 * Heading ids and the "On this page" list. Markdown headings get their ids from the compiler (decision 0142);
 * the generated `.whip` pages give theirs with {@link slug}. The search index reads them back from the built page.
 */
import { decodeEntities } from "./markdown";

/** One entry of a page's table of contents. */
export interface TocEntry {
  readonly depth: 2 | 3;
  readonly id: string;
  readonly text: string;
}

/**
 * A URL fragment for a heading in a generated page: lowercase words joined by hyphens.
 *
 * @example
 * slug("1xxx: Indentation and layout"); // "1xxx-indentation-and-layout"
 */
export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section"
  );
}

const HEADING = /<h([23])\s[^>]*?id="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;

const plain = (html: string) =>
  decodeEntities(html.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();

/**
 * The `h2` and `h3` headings with an id inside `<main>` of a rendered page, in document order.
 *
 * @example
 * headingsIn('<main><h2 id="setup">Setup</h2></main>'); // [{ depth: 2, id: "setup", text: "Setup" }]
 */
export function headingsIn(page: string): TocEntry[] {
  const start = page.indexOf("<main");
  const end = page.indexOf("</main>");
  if (start < 0 || end < 0) return [];
  return [...page.slice(start, end).matchAll(HEADING)].map((match) => ({
    depth: match[1] === "2" ? 2 : 3,
    id: match[2] ?? "",
    text: plain(match[3] ?? ""),
  }));
}

/**
 * "On this page" of an error page; the page gives its headings these ids.
 *
 * @example
 * ERROR_PAGE_TOC[0]; // { depth: 2, id: "example", text: "Example" }
 */
export const ERROR_PAGE_TOC: readonly TocEntry[] = [
  { depth: 2, id: "example", text: "Example" },
  { depth: 2, id: "why", text: "Why" },
  { depth: 2, id: "fix", text: "Fix" },
];

/**
 * "On this page" of a lint rule page: its examples, its messages when it has any, and how to set its level.
 *
 * @example
 * ruleToc(false).map((entry) => entry.id); // ["examples", "invalid", "valid", "setting-its-level"]
 */
export function ruleToc(hasMessages: boolean): TocEntry[] {
  const examples: TocEntry[] = [
    { depth: 2, id: "examples", text: "Examples" },
    { depth: 3, id: "invalid", text: "Reported" },
    { depth: 3, id: "valid", text: "Not reported" },
  ];
  const messages: TocEntry = { depth: 2, id: "messages", text: "Messages" };
  const level: TocEntry = { depth: 2, id: "setting-its-level", text: "Setting its level" };
  return [...examples, ...(hasMessages ? [messages] : []), level];
}

/**
 * Entries for headings a generated page writes with {@link slug} ids, such as the error index's ranges.
 *
 * @example
 * slugToc(2, ["1xxx: Indentation and layout"]); // [{ depth: 2, id: "1xxx-indentation-and-layout", text: ... }]
 */
export function slugToc(depth: 2 | 3, texts: readonly string[]): TocEntry[] {
  return texts.map((text) => ({ depth, id: slug(text), text }));
}
