---
title: Fetching data in the browser
description: "fetch lines in @client: JSON from an API, rendered on the server first and hydrated without a second request, refetched when their inputs change."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

A `fetch` line in `@client` loads JSON from an API, like Nuxt's `useFetch`. On a server-rendered page the server runs it while it renders, so the page arrives with the data; the browser takes the result from the page instead of asking again, and fetches by itself whenever the state the URL reads changes. On a static host, or a page rendered for the browser only, the browser does all the fetching.

::Sample(name="guides/Posts")

## How it works

- `posts` is an object with `data`, `pending`, `error` and `refresh()`. Read it like client state; you cannot assign `posts` itself (WHIP3009), but you may change its fields.
- The URL is browser code. It may read client state, stores, props and route data (`params.id`), which are captured as JSON like in any browser code.
- **On the server**, the line runs during rendering. A same-origin URL is answered by the app in process, without a network round trip. The page renders with the data.
- **The payload.** Each result goes into one JSON tag at the end of the page, keyed by the component, the line's name and the URL (or your `key`). When the browser starts, it reads the result from there: there is no second request and no flash of `pending`.
- **In the browser**, when state the URL reads changes, the line fetches again. A request still running is aborted, and an answer that arrives after a newer request started is dropped, so a slow first page can never overwrite the second.
- **Blocks on client values.** `@if`, `@for` and `@match` on `posts` (or any client state) become blocks the browser renders, in components with `@client`. The server renders them first; the browser renders them again with the same escaping when their values change, and morphs the result into place, keyed by `key`, with transitions. A block can hold elements, text, handlers, bindings and transitions, but not components, `@html` or `@markdown` (WHIP3026).
- **JSON only.** The response must be JSON. Anything else, a network error or a status of 400 or more becomes `error`: `{ status, message }`.

## Options

An object literal after the URL, checked by the compiler (WHIP3025):

::Sample(name="guides/FetchOptions")

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `server` | `boolean` | `true` | `false`: the server renders `pending` and the browser fetches after load. |
| `lazy` | `boolean` | `false` | `true`: the server does not wait for the API; the page renders `pending` and the browser fetches right after load. |
| `immediate` | `boolean` | `true` | `false`: nothing is fetched until `refresh()` is called or the URL's inputs change; `pending` is `false` until then. |
| `key` | `string` | component, name and URL | The payload key, when two lines must share a result or the URL is long. |
| `pick` | `string[]` | all fields | Only these fields of the JSON, or of each item of an array, are kept, on the server and in the browser. |
| `default` | data's type | `null` | `data` before the first answer and after an error. |
| `dedupe` | `"cancel"` or `"defer"` | `"cancel"` | What `refresh()` does while a request runs: abort it and start again, or wait for it. A changed URL always aborts. |
| `headers` | `Record<string, string>` | none | Extra request headers. `accept: application/json` is always sent. |
| `credentials` | `"same-origin"`, `"include"` or `"omit"` | `"same-origin"` | Cookies. With `"include"` the server forwards the visitor's cookies to same-origin calls while rendering, and the browser sends cookies to listed origins. |
| `timeout` | seconds or a duration such as `"30s"` | `fetch.timeout` | How long the server waits for the line while rendering, body included, before it becomes `error`. Requests the browser makes have no limit. |

`fetch posts: Post[] = url` types `data` as `Post[] | null`; `whippet check` checks the URL, the options and every use of the result.

## Where requests may go

Relative URLs are joined to `runtimeConfig.public.apiBase` when it is set, so one build can point at another backend with `WHIPPET_PUBLIC_API_BASE`. The page's own origin and `apiBase`'s are always allowed; any other origin must be listed in `fetch.origins`:

::Snippet(file="framework/config-fetch.ts")

The list is checked on the server and in the browser, and when the config has a Content Security Policy, its `connect-src` gets the listed origins (starting from `default-src` when it has no `connect-src` of its own).

The page's own origin on the server is the origin of `site.url` when the config sets it, not the request's `Host` header, which the client writes. Relative URLs resolve against it and are answered in process. Outside production, the dev server's own address (`http://localhost:3000`) counts as the own origin too, so a line written against it keeps working.

## Time and size limits

On the server each line has `fetch.timeout` (default 10 seconds) to answer, body included, and may read at most `fetch.maxSize` (default `"5mb"`). A slower or larger answer is cancelled and becomes `error` with status `0`, and the page renders its error state instead of waiting. A line's own `timeout` option replaces the config's for that line. A line also stops when the visitor leaves (`ctx.signal`, see [cancellation](/guides/streaming#cancellation)); a same-origin line's server route then sees its own `ctx.signal` abort.

## Security

::Callout(title="Everything in the payload is visible to users" tone="warning")
  The payload is part of the page's HTML. Anyone can read it with View Source, including fields the template never shows. Use `pick` to keep only the fields the page needs, and never fetch secrets in a `fetch` line: load them in a `@route` load or a live component's `@server`, which stay on the server.

- The payload is escaped like all JSON Whippet writes into a page: `<`, `>` and `&` become JSON Unicode escapes, so no value can close the tag or start markup.
- The visitor's cookies reach an in-process call only with `credentials: "include"`. Without it, the API sees an anonymous request even while the server renders a signed-in page.
- Browser code is compiled ahead of time, so a page with `fetch` lines still works under `script-src 'self'` without `'unsafe-eval'`.
- A slow or huge answer from a listed origin cannot hold the render or the server's memory: the time and size limits above end it.
- With the page cache on, set `site.url`: without it, the cache keys pages on the request's host as well, so a request with a forged `Host` header cannot fill the entry other visitors get.

## Limits

- A live action re-renders its component without running its `fetch` lines; the browser keeps its own results.
- Smooth navigation loads the next page's HTML, which carries its payload, so moving between server-rendered or prerendered pages never calls the API from the browser.
- Results are JSON data: dates arrive as strings, and Maps and class instances are not supported.
- Only `GET` requests. Send changes with an action of a live component or a server route.
- `fetch.timeout`, a line's `timeout` and `fetch.maxSize` limit the server only; a slow request in the browser keeps the line `pending`.
