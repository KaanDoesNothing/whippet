# 0741: Streamed pages

**Status:** accepted, 2026-12-31. Item 2 of [0020](0020-next-wave.md). Security-relevant (Content Security Policy).

## What streams

A page streams when an `@await` block (0740) meets a value that is still loading. Its `@route` loads that are not
deferred run first, as before, so they can still redirect, answer 404 or fail with the error page: the status line
is only sent once they are done. Then the page and its layouts render with each block's `@pending` content, and the
response goes out at once: the document up to `</body>`, with the head complete (styles, scripts, fonts, tags).
Each block's content follows as soon as it is ready, in the order the loads finish, then the end of the document.

## How content reaches its place

The shell marks each block with two comments, `<!--w:d:1-->` and `<!--/w:d:1-->`, around its `@pending` content.
Comments take no part in layout, so a block inside a flex or grid container, a list or a table row changes nothing.
Later content arrives at the end of the body as `<template data-w-chunk="1">…</template><!--w:c-->`.

A small script (`placeStreamed`, about 1.7 KB unminified) replaces what lies between the markers with the
template's content. It is linked from the head only on pages that stream, as
`<script async src="<path>/stream/<hash>.js">`, served by the plugin with a year-long `immutable` cache:

- **CSP without `unsafe-inline`.** React, Remix and SvelteKit place streamed content with inline scripts, which a
  strict policy refuses unless it carries a nonce. An external same-origin script needs only `script-src 'self'`,
  which the e2e test runs under.
- **`async`, classic.** It runs as soon as it arrives, while the page is still loading. A module script would wait for
  the whole document, so nothing would move before the end.
- **Complete templates only.** The browser may run the script while it is still parsing a template; the comment
  after each template says the template is whole. At `DOMContentLoaded` every template left is placed.
- **Nested blocks.** An `@await` inside late content gets its own chunk. The server holds a chunk until its markers
  have been sent, and the script places in a loop, so the order never matters.
- It dispatches `whippet:streamed` on the document with the block's id.

Without JavaScript, templates are inert: the `@pending` content stays where it is and the late content never shows.
The layout is unchanged (tested in Chromium with JavaScript off). This is the fallback; a page whose content must
reach visitors without JavaScript should not defer it.

## When a page is sent whole

Every `@await` waits, and the page is one string as before, for:

- **prerendering** (`whippet build` sends `x-whippet-prerender`, and the plugin streams nothing while
  `WHIPPET_PRERENDER` is set) and SPA builds;
- **smooth navigation**, which reads the whole response before it swaps (`x-whippet-navigate`). _Changed by
  [0775](0775-streamed-navigation.md): navigation gets the stream and shows the shell at once._
- **crawlers and link previews**, by `User-Agent` (`bot`, `crawl`, `spider`, `slurp`, `facebookexternalhit`,
  `embedly`, `preview`), so they index the content and not the pending message;
- **`HEAD`**, and **routes with a cache rule or `tags`** (0413, 0743): the page cache and CDNs keep whole pages;
- **`http: { stream: false }`**, and `render()` in hand-written routes;
- a page without `@whippetHead`, which cannot link the script: its blocks are filled in on the server.

## Errors

A load that fails shows `@catch`, or a `role="alert"` paragraph, and is logged as `deferred content failed`. A
template error in late content is logged and shows the same paragraph: the status was sent. In a page sent whole,
a template error still fails the page as before.

## The head

Late content may hold a live or client component or a helper the shell did not need. After the last chunk the
server works out the head again for the whole page and appends what is new (runtime, push, helpers, client bundle)
before `</body>`. Module scripts and stylesheets load once however often they appear. The fetch payload of `@client`
`fetch` lines is placed when the shell is made; fetches inside late content run on the server only (gap, closed by
[0776](0776-fetch-payload-in-late-content.md): each chunk carries its entries).

## Not chosen

- **Shadow DOM slots** (out-of-order without JavaScript): the shell would live in a shadow root, which page
  stylesheets do not reach and the live runtime does not see.
- **In-order streaming** (wait at each block): works without JavaScript but holds back everything after the first
  slow block, which is most of the point.
- **A nonce for an inline script**: Whippet does not generate nonces today, and every page's policy would have to
  carry one.
