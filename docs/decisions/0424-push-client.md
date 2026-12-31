# 0424: The push client and refreshes

**Status:** accepted, 2026-12-30.

## A separate script, only where needed

`src/client/push/entry.ts` is bundled on its own and served at `{path}/push/<hash>.js`. `@whippetHead` links it
after the runtime only when the page's HTML contains a ` data-w-listen="` attribute (only a live root writes one;
escaped text cannot hold the quote), as for the client bundle (0271). `whippet build` writes `_whippet/push.js`.

**Sizes, measured with `Bun.gzipSync` on the minified bundles:** the push script is 1 381 bytes gzipped. The runtime
grew by about 100 bytes gzipped for the refresh listener and the token renewal (10 829 without them, 10 931 with
them; the rest of the growth since the 10 412 baseline came from file uploads, 0456). The bench records
`push script (gzip)` as a new exact size.

## Contract between the two files

As with navigation (0312), they share only DOM events: the push script fires `whippet:refresh` (not bubbling) on a
root, and the runtime queues a refresh for that component. `whippet:push` (bubbling, `detail: {topic, detail}`) is
fired for each published detail.

## Refresh

A refresh is an action request with `refresh: true` and no `action`, through 0182's endpoint with the same order of
checks; the rate-limit hook sees `action: ""`, and a component without `listen` gets 400. It sends the bound values
changed since the last request, so the server renders what the visitor is typing, and the morph keeps focus and
caret exactly as after an action. At most one refresh waits in a component's queue; pushes meanwhile are covered by
it. A refresh that fails offline or with an error is silent (no notice: the visitor did nothing); 403 and 409
reload, as for actions.

## Connection

One `fetch` per page for all listening roots. Reconnects after `min(30 s, 1 s × 2^n)` with 50 to 100 % jitter; the
counter resets on `open`. 403 and 409 reload the page; other 4xx stop with a console error. After a navigation
(`whippet:navigated`) the roots are scanned again: when they changed, the old stream is aborted and a new one is
opened (or none when the page has no listening component), so leaving a page releases its stream.
