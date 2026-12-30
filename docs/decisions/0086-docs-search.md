# 0086: Docs search is a static index and a small script

**Status:** accepted, 2026-12-30

The brief requires search on the docs site. The site is static HTML with no server, and should stay light on
JavaScript.

## Decision

- **Index at build time.** For every page except `/search`, `build.ts` writes one entry to `dist/search.json`
  (`lib/search.ts`): title, path, sidebar section, `h2` and `h3` headings with their ids, and up to 6,000
  characters of the page's main text. The whole index is about 150 KB before compression for some 75 pages,
  and is fetched only when the search box first gets focus.
- **Matching in `client/site.ts`.** No library. The query is split into words, and every word must appear.
  A word in the title scores most, then a word in a heading, then a word in the text. When a heading matches
  and the title does not, the result links to that heading (`/page#id`) and shows it. Each result shows its
  section and a short piece of text with the matched words marked. Results are built with DOM methods, never
  with `innerHTML`. `/` focuses the box, the arrow keys and Tab move through results, and Escape clears.
- **Without scripts.** The box is a normal `form` with `action="/search"`. Submitting it opens the search page,
  which lists every page of the site by section. With the script, the same page shows all results for `?q=`.

## Alternatives considered

- **Pagefind, Lunr, MiniSearch or FlexSearch.** They add stemming and fuzzy matching, but each is a new
  dependency, and Pagefind adds a build step and its own UI. At this size a substring match is fast and good
  enough. If the index grows past about 1 MB, or readers miss results because of word forms, reconsider
  MiniSearch with a decision record.

## Consequences

- No new dependency.
- Matching is literal: "layouts" finds "layouts" but not "layout's". That is acceptable for docs whose
  vocabulary is mostly code names.
