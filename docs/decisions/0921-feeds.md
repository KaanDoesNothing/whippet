# 0921: `feed()` writes RSS 2.0 and Atom

**Status:** accepted, 2027-01-01. Finding 2 of [0910](0910-content-dogfooding-findings.md); the user left the call
to Claude.

## Problem

Nothing in Whippet or its docs covered feeds. The magazine wrote RSS and Atom by hand: XML escaping, RFC 822 and
RFC 3339 dates, absolute links, `atom:link rel="self"`, an author for every Atom entry. Each of those is easy to
get wrong, and a collection already has every field a feed needs.

## Decision

- **One function with a format**, `feed(items, { format: "rss" | "atom", title, path, ... })` in
  `whippet-lang/content`, rather than `rssFeed()` and `atomFeed()`: the options are the same, and a site that
  offers both calls it twice with a different `format`. It returns the XML as a string (a `Promise`, because
  `item` may be async), which a route answers with `FEED_TYPES[format]`.
- **Items, or anything with `item`.** `FeedItem` is `title`, `link`, `date` and optional `updated`, `summary`,
  `content`, `author`, `categories`, `id`. Any list, a collection's entries included, is mapped with `item`; there
  is no default mapping from frontmatter, because a collection's URL and field names are the app's.
- **Absolute links from `site.url`.** `link`, `path` and the items' links may be paths, made absolute with
  `siteUrl()` (0902); absolute URLs pass through.
- **Valid by construction.** Every text value is escaped, characters XML 1.0 forbids are dropped, CDATA splits
  `]]>`. RSS always has a channel `description` (the title by default) and a self link; Atom always has `id`,
  `updated` (the newest item's date, or 1970 for an empty feed, so a prerendered file does not change on every
  build), a self link, and an author for every entry (the entry's, the feed's `author`, else the feed's title).
- **`renderEntry(entry)`** renders a collection entry to HTML outside a page, for `content`: the entry's component
  rendered without a request. Atom writes `xml:base` with the item's link, so relative links resolve.
- **Served like any file.** The guide shows a route in `app/server.ts` whose path is listed in `prerender.routes`,
  so builds write the feed as a file (0911) and `--static --without-server` keeps it (0920).

## Limits

- No JSON Feed: no reader in common use needs it, and the function can gain a format later.
- RSS has no base URL, so relative links in `content` depend on the reader resolving them against the item link.
- The list is used in the given order; `limit` keeps the first items.

Tests: `packages/whippet/test/content/feed.test.ts`, `renderEntry` in `test/content/content.test.ts`; the magazine
parses all four of its feeds with the browser's XML parser in `examples/magazine/test/magazine.e2e.ts`.
