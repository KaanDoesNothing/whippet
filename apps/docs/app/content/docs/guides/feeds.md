---
title: Feeds
description: "RSS 2.0 and Atom feeds from a collection with feed(): escaped, absolute links from site.url, written as files by prerendered and static builds."
imports:
  Snippet: ../../../components/Snippet.whip
---

A feed lets readers follow a site in a feed reader. `feed()` from `whippet-lang/content` turns a collection, or any list, into an RSS 2.0 or Atom document: it escapes the text, writes the dates each format wants, and makes every link absolute from `site.url`. Answer it from an Elysia route in `app/server.ts`, and list the route's path in `prerender.routes`, so every build writes it as a file:

::Snippet(file="framework/feeds.ts")

::Snippet(file="framework/config-feeds.ts")

Let readers' browsers find the feed with a link in the layout's head: `link(rel="alternate" type="application/rss+xml" title="Field notes" href="/feed.xml")`.

## How it works

- `feed(items, options)` returns the XML as a string. Give it `FeedItem`s, or any list with `item`, a function that maps one element to a `FeedItem`; it may be async, for example to look up an author.
- Links and the feed's own `path` may be paths of the site, which become absolute with `site.url` (as [`siteUrl()`](/guides/head-and-seo) does), or absolute URLs, which stay as they are. Feed readers have no base address, so relative links would break.
- RSS gets `pubDate` and `lastBuildDate` in RFC 822 (`Sat, 02 Jan 2027 08:30:00 GMT`); Atom gets `published` and `updated` in RFC 3339. The feed's date is its newest item's.
- Each format's required elements are always written: RSS's channel `description` (the title when you give none) and `atom:link rel="self"`; Atom's `id`, `updated`, self link and an author for every entry (the feed's `author`, else its title, for entries without one).
- An item's `id` defaults to its absolute link, a permanent `guid` in RSS. Give an `id` when links may change.
- `renderEntry(entry)` renders a collection entry's Markdown to HTML outside a page, for an item's `content`. RSS writes it in `content:encoded`, Atom in `content type="html"` with `xml:base` set to the item's link, so its relative links resolve.
- A prerendered or static build requests each listed path and writes the answer to that file ([prerendering](/guides/prerendering#feeds-and-other-files)). `whippet build --static --without-server` does too, so a static site keeps its feeds ([static output](/guides/static-and-spa#server-parts)).
- For one feed per language, call `feed()` once per locale with the locale's entries, `path: "/fr/feed.xml"` and `language: "fr"`. `examples/magazine` does this in `app/feeds.ts`.

## Options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `format` | `"rss" \| "atom"` | required | RSS 2.0 or Atom (RFC 4287). |
| `title` | `string` | required | The feed's name. |
| `path` | `string` | required | Where the feed is served, such as `/feed.xml`: its self link. |
| `description` | `string` | the title | RSS `description`, Atom `subtitle`. |
| `link` | `string` | `/` | The page the feed belongs to. |
| `language` | `string` | none | RSS `language`, Atom `xml:lang`. |
| `author` | `string` | none | The feed's author, and the author of entries without one. |
| `limit` | `number` | all | How many items to keep, from the start of the list. |
| `item` | `(item) => FeedItem` | none | Maps each element; needed unless the items are `FeedItem`s. |

A `FeedItem` has `title`, `link` and `date` (a `Date`), and optionally `updated`, `summary` (plain text), `content` (HTML), `author`, `categories` and `id`. Answer with the content type in `FEED_TYPES.rss` or `FEED_TYPES.atom`.

## Security

- Every text value is escaped, and characters XML cannot hold at all (most control characters) are dropped, so a title with `<` or `&` cannot break the document or inject markup.
- `content` is HTML that readers render. Pass only HTML you trust, such as your own Markdown from `renderEntry`; render visitors' Markdown with `renderMarkdown` first.

## Limits

- The list is used in the order given; collections are already sorted, newest first, by `sort: "date"`.
- An item without a valid `date` fails with its position and title.
- `renderEntry` renders without a request: components in the Markdown see no visitor. Links stay as written, so RSS readers resolve relative ones against the item link, which most do.
