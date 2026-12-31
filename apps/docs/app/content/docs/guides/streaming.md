---
title: Streaming
description: "defer() in @route and @await blocks: send the page at once and its slow parts as they finish, in the same response."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A page with a slow load does not have to wait for it. Wrap the load in `defer()` and show it with `@await`: the page goes out at once with a placeholder, and the content follows in the same response when the load finishes. The browser shows the page while the slow part is still on its way.

::Snippet(file="framework/app/pages/dashboard.whip")

`stats` is awaited as usual. `report` starts at the same moment but the page does not wait for it: visitors see the heading, today's numbers and "Loading the monthly report…", and the table replaces that line when the report arrives.

## How it works

### `defer()` and `@await`

`defer(value)` is a built-in of `@route`, like `redirect()` and `notFound()`. It starts the work and gives the template a `Deferred` value instead of the result. Loads after it run at once.

`@await name` renders its content when the value is ready, with the loaded value under the same name. Two branches may follow it, in this order:

- `@pending` shows while the value loads.
- `@catch` (or `@catch error`, to read the failure) shows when the load fails. Without `@catch`, a short message with `role="alert"` shows instead, and the error is logged.

For a value that is not a plain name, name it with `as`: `@await page.comments as comments`. A component can take a `Deferred` prop (the type comes from `whippet-lang`) and `@await` it; it then streams like the page.

### What goes over the wire

::Snippet(file="framework/stream-response.txt")

1. The loads that are not deferred run first. They can still redirect, answer 404 or fail with your error page, because nothing has been sent yet.
2. The page and its layouts render with each block's `@pending` content, and everything up to `</body>` is sent, with the complete head.
3. Each block's content arrives at the end of the body as an inert `<template>`, as soon as its load finishes, in any order. A small script moves it into place, between two comments that mark the block. Comments do not affect layout, so a block inside a grid, a list or a table stays where it is.
4. Scripts the late content needs, such as the runtime of a live component inside it, come last, then the end of the document.

The response is compressed piece by piece, so the browser can show the first part before the rest exists. Pages also get a `Link` header naming their stylesheets, scripts and fonts; a CDN with early hints sends it to the browser as a `103 Early Hints` answer before the page.

### When the page is sent whole

Every `@await` then waits for its load, and the page arrives in one piece, with no placeholders and no script:

- prerendering in `whippet build`, and SPA builds;
- smooth navigation between pages, which reads the whole page before it swaps;
- crawlers and link previews, recognised by their `User-Agent`, so they index the real content;
- routes with a `cache` rule (`swr`, `isr`) or `tags`, so caches keep whole pages;
- `render()` in a hand-written route, and `HEAD` requests.

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `http.stream` | boolean | `true` | `http: { stream: false }` sends every page whole |

Streaming needs nothing else: a page streams when it has an `@await` block whose value is still loading.

## Security

The script that places content is a file served by the app (`/_whippet/stream/<hash>.js`), linked only from pages that stream. No inline script is used, so a Content Security Policy with `script-src 'self'` works, without nonces.

Once the first part is sent, the status code cannot change. A deferred load that throws `notFound()` or `redirect()` counts as a failure and shows `@catch`. Keep checks that decide whether the visitor may see the page in loads that are not deferred, or in a layout.

## Limits

::Callout(title="Without JavaScript, deferred content does not appear" tone="warning")
  The late content arrives in a `<template>`, which browsers never show by themselves. Without JavaScript the page keeps its layout and shows the `@pending` content. Do not defer content that must reach visitors who turn JavaScript off; crawlers get the whole page.

- `@await` cannot be used in a live component (WHIP3032): it renders again after each action, all at once. Load its data in `@server` instead, or put the `@await` around it in the page.
- `@await` cannot be used inside a block that renders in the browser (WHIP3026).
- `fetch` lines of client components inside late content are not pre-filled from the server; they load in the browser.
- Content placed late is not part of the response's cache tags, which is why pages with `tags` are sent whole.
- `whippet:streamed` is dispatched on the document after each block is placed, with the block's id as `detail.id`.
