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

`defer(value)` is a built-in of [`@route`](/reference/route), like `redirect()` and `notFound()`. It starts the work and gives the template a `Deferred` value instead of the result. Loads after it run at once.

`@await name` ([control flow](/reference/control-flow)) renders its content when the value is ready, with the loaded value under the same name. Two branches may follow it, in this order:

- `@pending` shows while the value loads.
- `@catch` (or `@catch error`, to read the failure) shows when the load fails. Without `@catch`, a short message with `role="alert"` shows instead, and the error is logged.

For a value that is not a plain name, name it with `as`: `@await page.comments as comments`. A component can take a `Deferred` prop (the type comes from `whippet-lang`) and `@await` it; it then streams like the page.

### What goes over the wire

::Snippet(file="framework/stream-response.txt")

1. The loads that are not deferred run first. They can still redirect, answer 404 or fail with your error page, because nothing has been sent yet.
2. The page and its layouts render with each block's `@pending` content, and everything up to `</body>` is sent, with the complete head. A comment, `<!--w:s-->`, ends this first part, and the `x-whippet-stream` header says the page streams; smooth navigation reads both.
3. Each block's content arrives at the end of the body as an inert `<template>`, as soon as its load finishes, in any order. A small script moves it into place, between two comments that mark the block. Comments do not affect layout, so a block inside a grid, a list or a table stays where it is.
4. Scripts the late content needs, such as the runtime of a live component inside it, come last, then the end of the document.

`fetch` lines of client components inside late content run on the server like those in the shell. Their results travel with the block's content, so the components show the data at once and the browser does not fetch it again.

The response is compressed piece by piece, so the browser can show the first part before the rest exists. Pages also get a `Link` header naming their stylesheets, scripts and fonts; a CDN with early hints sends it to the browser as a `103 Early Hints` answer before the page.

### Smooth navigation

With [smooth navigation](/guides/navigation) on, moving to a page that streams works like a full load of it. The page shows as soon as its first part has arrived, with each block's `@pending` content, and focus, scroll and the title announcement happen then. Each block's content takes its place when it arrives, and live and client components inside it start. Navigating elsewhere before the content has arrived stops the response, so nothing of the old page lands on the new one. The code that reads a streamed page is a small file: a page that streams preloads it, and so does hovering a link to one, so the click never waits for it.

### Scroll, focus and scripts in late content

- **A `#hash` target inside late content.** On a full load the browser scrolls to it when it arrives. After a smooth navigation the page scrolls to it and focus moves to it, as for a target that was there at once.
- **Back and forward.** A streamed page fetched again gets its scroll position back as its content arrives, once the page is tall enough.
- **The visitor comes first.** Once they scroll, press a key, touch or click before the content arrives, neither the target nor the saved position moves the page.
- **Scripts inside an `@await` block** run once, when the content is placed, on a full load and after a navigation alike. Under a Content Security Policy they are files (`script(src="/chart.js")`), like any other script.

### Cancellation

A visitor who leaves, or a prefetch nobody clicked, stops the response: the server writes nothing more. Loads that are still running are told through `ctx.signal`, an [`AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal) per request. Pass it to the slow call, as the dashboard above does with `monthlyReport(ctx.signal)`, and the call stops instead of finishing for nobody. A load that ignores the signal runs to its end, and its result is dropped.

The signal aborts when:

| When | `ctx.signal.reason.message` |
| --- | --- |
| The client disconnects, before or during the response | `The client disconnected.` |
| Whoever read a streamed page stopped reading it without disconnecting | `The client stopped reading the page.` |
| A streamed page is complete while a deferred load that no `@await` shows still runs | `The page is complete.` |

The reason is a `DOMException` named `AbortError`, which is what `fetch` and `signal.throwIfAborted()` throw. Such an error, while the request's signal is aborted, is not a server error: nothing is logged, a block shows no error message, no error page is rendered, and the trace's span gets `whippet.cancelled: true` instead of an error status. Everywhere else `ctx` exists, the signal is the same: in `@route` loads that are not deferred, live actions, server routes and middleware.

What stops with it:

- **`fetch` lines** combine it with their own time limit; a same-origin line's request, answered in process, gets an aborted `ctx.signal` of its own.
- **Queries**, through `db.withSignal(ctx.signal)`: Postgres cancels a statement that is running; SQLite checks before each statement, since `bun:sqlite` cannot interrupt one.
- **Your own calls** that take a signal, such as `fetch`, `setTimeout` from `node:timers/promises` and `once` from `node:events`. Combine it with a timeout of your own: `AbortSignal.any([ctx.signal, AbortSignal.timeout(5_000)])`.

::Snippet(file="framework/cancellation.ts")

Jobs, scheduled tasks and listeners have no visitor, so they are not tied to a request: a job `enqueue`d by a page runs to its end even if the visitor left. A job's own `ctx.signal` aborts when it runs past its timeout or the worker stops.

### When the page is sent whole

Every `@await` then waits for its load, and the page arrives in one piece, with no placeholders and no script:

- prerendering in `whippet build`, and SPA builds;
- crawlers and link previews, recognised by their `User-Agent`, so they index the real content;
- routes with a `cache` rule (`swr`, `isr`) or `tags`, so caches keep whole pages;
- `render()` in a hand-written route, and `HEAD` requests.

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `http.stream` | boolean | `true` | `http: { stream: false }` sends every page whole |

Streaming needs nothing else: a page streams when it has an `@await` block whose value is still loading. Streamed pages work with [CDN cache tags](/guides/cdn-caching), and [performance](/guides/performance) shows how to measure them with `whippet bench`. Every key: [configuration reference](/reference/options#http-stream).

## Security

The script that places content is a file served by the app (`/_whippet/stream/<hash>.js`), linked only from pages that stream. No inline script is used, so a Content Security Policy with `script-src 'self'` works, without nonces.

Once the first part is sent, the status code cannot change. A deferred load that throws `notFound()` or `redirect()` counts as a failure and shows `@catch`. Keep checks that decide whether the visitor may see the page in loads that are not deferred, or in a layout.

## Limits

::Callout(title="Without JavaScript, deferred content does not appear" tone="warning")
  The late content arrives in a `<template>`, which browsers never show by themselves. Without JavaScript the page keeps its layout and shows the `@pending` content. Do not defer content that must reach visitors who turn JavaScript off; crawlers get the whole page.

- `@await` cannot be used in a live component (WHIP3032): it renders again after each action, all at once. Load its data in `@server` instead, or put the `@await` around it in the page.
- `@await` cannot be used inside a block that renders in the browser (WHIP3026).
- After a smooth navigation back or forward to a page that was left before its late content arrived, the page is loaded again, with the `@pending` content until the rest arrives.
- A deferred load stops when the visitor leaves only if it passes `ctx.signal` on; a promise cannot be stopped from outside. Stopping is cooperative on purpose: work that writes should finish or roll back as a whole, so pass the signal to reads, and to writes only inside a transaction.
- A SQLite statement that has started runs to its end; the signal is checked before each statement.
- On a full load, a `#hash` target that arrives after the visitor scrolled gets its `id` back only at the `load` event, so the browser does not jump to it; `:target` does not match it then.
- Content placed late is not part of the response's cache tags, which is why pages with `tags` are sent whole.
- `whippet:streamed` is dispatched on the document after each block is placed, with the block's id as `detail.id`.
