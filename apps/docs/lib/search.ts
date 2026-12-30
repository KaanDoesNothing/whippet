/**
 * The static search index, written to `dist/search.json` at build time and read by `client/site.ts`.
 * See decision 0086: a few hundred kilobytes of JSON and a word match are enough for a site this size,
 * so there is no search library.
 */
import type { TocEntry } from "./toc";

/** One page in the index. Short keys would save little after compression, so they stay readable. */
export interface SearchEntry {
  readonly title: string;
  readonly path: string;
  /** Sidebar section, shown next to a result, for example "Guides". */
  readonly section: string;
  /** `h2` and `h3` headings with their ids, so a result can link to the matching part of a page. */
  readonly headings: readonly { readonly id: string; readonly text: string }[];
  readonly text: string;
}

/** Enough text to find any page by its words without shipping every code sample twice. */
const TEXT_LIMIT = 6000;

/**
 * Builds one index entry from a rendered page.
 *
 * @example
 * searchEntry({ title: "Layouts", path: "/guides/layouts", section: "Guides", toc, text: pageText(html) });
 */
export function searchEntry(page: {
  readonly title: string;
  readonly path: string;
  readonly section: string | null;
  readonly toc: readonly TocEntry[];
  readonly text: string;
}): SearchEntry {
  return {
    title: page.title,
    path: page.path,
    section: page.section ?? "Whippet",
    headings: page.toc.map(({ id, text }) => ({ id, text })),
    text: page.text.slice(0, TEXT_LIMIT),
  };
}
