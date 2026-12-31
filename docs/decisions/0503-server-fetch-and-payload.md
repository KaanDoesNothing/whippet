# 0503: Fetch on the server, the payload and hydration

**Status:** accepted, 2026-12-30. Implements the addition to [0014](0014-static-spa-and-client-fetch.md).
Security-relevant.

## Server

The compiled render runs each line after the client state: `const posts = await $w.fetchData({ id, name, url,
options })`. A page route wraps its answer in `withFetchScope` (`src/server/fetch.ts`, AsyncLocalStorage) with the
request, a dispatcher, the allowed origins, `apiBase` and whether the page is rendered for the browser only.

- A **same-origin** URL is dispatched in process: `server.fetch(request)` of the running Bun server, or the
  plugin's `app.handle` when there is none (tests, prerendering). Middleware, route rules and hooks run as for any
  request; there is no network round trip. Requests carry `x-whippet-fetch: 1`.
- **Cookies** are forwarded only with `credentials: "include"`; without it the API sees an anonymous request.
- **Other origins** use the global `fetch`, only when allowed ([0507](0507-fetch-origins-and-credentials.md)).
- A key is fetched once per page, whichever component asks for it.
- Outside a page request (a live action, `Component.render` on its own), on pages rendered for the browser only
  ([0506](0506-render-client.md)), and for `server: false`, `lazy` and `immediate: false`, nothing is fetched: the
  result is `pending` (or idle with its `default`). A live action therefore never fetches again; the browser keeps
  its own result, because client state wins after every morph (0272).

## Payload

`renderWithHead` writes `<script type="application/json" id="whippet-data">` with
`{"origins": [...], "data": { key: { "data": ... } | { "error": ... } }}` **at the end of the body**, escaped like the
public config tag (`<`, `>` and `&` as Unicode escapes). Not in the head: navigation never removes head scripts
(0313), so payloads would pile up there, while the body is replaced and the next page's payload comes with it. The
tag is written when there is a result or an allowed origin.

## Hydration

The browser's first run of each line computes the same key from the same inputs (client state and captures are the
server's) and takes the entry from the payload: no request and no `pending` flash. Every later run fetches.

## Raised: payload files

0014's addition says prerendering "stores each page's payload next to its HTML" and navigation "loads the payload
file". Whippet's navigation fetches the next page's full HTML (0315), which already carries its payload, so a
separate `_payload.json` would be a second copy no code reads. The browser test proves the intent instead: moving
between prerendered pages never calls the API from the browser. If whole pages are ever rendered in the browser,
payload files become useful and can be added then.
