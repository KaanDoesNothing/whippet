# 0911: Prerendering writes listed files such as feeds

**Status:** accepted, 2027-01-01. Found by the magazine (0910). Extends [0165](0165-prerender-output-and-serving.md).

## Problem

A content site has files that are not pages: RSS and Atom feeds, a JSON index for search. In Whippet they are
Elysia routes in `app/server.ts` (or server routes). Listing `/feed.xml` in `prerender.routes` failed the build
with "answered 200 application/rss+xml, not a 200 HTML page", so a prerendered build rendered the feed on every
request under `whippet start`, and Vercel sent it to the function instead of its CDN. The docs site works around
the same gap with a script after the build.

## Decision

- A path in `prerender.routes` whose last segment has a file extension (`/feed.xml`, `/fr/search.json`) is
  requested like a page, and a `200` answer of any type is written to exactly that file under `dist/public`, the
  bytes as they are. Nuxt does the same for server routes it prerenders.
- Such a path must answer `200`, as any listed path must. A file that already exists in `dist/public` (copied from
  `public/`) is never overwritten: the build fails and names it.
- The crawl still never follows links to files, so only paths the project lists are written, and they are not
  pages: they are not in the sitemap and do not count as pages for `--static`.
- `whippet start`, a static host and Vercel serve the file from `public/` like any other, with its type from the
  extension (`application/xml` for `.xml`). The build says `wrote N route files`.
- `--static` still refuses `app/server.ts` and server routes; see finding 1 of 0910.

Test: `packages/whippet/test/site/units.test.ts`, "a listed path with a file extension is written as that file".
