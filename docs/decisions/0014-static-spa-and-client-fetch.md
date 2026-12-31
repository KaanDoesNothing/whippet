# 0014: Static and SPA-style output with data fetched in the browser

**Status:** accepted, 2026-12-30. The user asked for "generating to a static page or prerender SPA and just fetch
from API like Nuxt". `whippet build --static` (0302) already writes plain files for pages whose data is known at
build time. This adds the other half: pages whose data comes from an API in the browser.

## Decision

1. **Client fetches.** A new `@client` line, `fetch name = expr`, loads JSON in the browser:

   ```pug
   @client
     state page = 1
     fetch posts = `/api/posts?page=${page}`

   @if posts.pending
     p Loading…
   @else if posts.error
     p.error {posts.error.message}
   @else
     @for post in posts.data key post.id
       article {post.title}
   ```

   `posts` exposes `data`, `pending`, `error` and `refresh()`. The URL is browser code (decision 0260); when the
   state it reads changes, the request runs again, the previous one is aborted, and late answers never overwrite
   newer ones. Requests are same-origin by default; other origins must be listed in config
   (`fetch: { origins: [...] }`), and the Content Security Policy's `connect-src` is derived from that list.
   Results are typed through `whippet check` from an optional type argument (`fetch posts: Post[] = ...`).
   Because `@if`/`@for` on client values must run in the browser, those blocks become client-rendered
   templates inside `@client` components only (they stay server-only elsewhere, as the brief requires).

2. **Client-only pages.** A route rule or page flag `render: "client"` (and `routeRules` `{ ssr: false }` as an
   alias) prerenders the page's shell at build time (layout, head, static markup, `pending` states) and leaves the
   data to client fetches. Such pages work on any static host.
3. **SPA output.** `whippet build --static --spa` writes every page this way, adds a `200.html`/`index.html`
   fallback for hosts that rewrite unknown paths, and turns on smooth navigation (decision 0011) so moving
   between pages never reloads. An `apiBase` runtime setting (public runtime config) points fetches at a separate
   backend, which can be a Whippet app's `app/api` routes or any other API.

Implemented by [0500](0500-fetch-line.md) to [0509](0509-spa-example-and-tests.md).

Everything else stays as it is: server rendering remains the default and the recommended mode, and pages that
need sessions or live components still need a server.

## Addition: server fetch and hydration, like Nuxt's `useFetch` (same day)

The user asked for the fetch to behave like Nuxt's, with hydration. So `fetch` is universal, not browser-only:

- **Server first.** On a server-rendered page, a `fetch` line runs during rendering (same-origin URLs call the app
  in process, without a network round trip; other origins go through `fetch` with the same allow list), and the
  page is rendered with the data.
- **Payload and hydration.** The results are written into the page as one escaped JSON payload, keyed by a stable
  key (derived from the URL and the component, or given explicitly). In the browser the runtime reads the payload
  instead of fetching again, so there is no second request and no flash; later changes to the URL's inputs fetch
  in the browser as before.
- **Options**, written as an object literal in the same way as transition options: `server: false` (browser
  only), `lazy: true` (render immediately with `pending`, then fetch), `key`, `pick` (only these fields go into
  the payload, so private fields stay on the server), `default`, `immediate: false` with `refresh()`,
  `dedupe: "cancel" | "defer"`, and `headers`. Cookies are forwarded to same-origin calls during server rendering
  only when `credentials: "include"` is set.
- **Static and SPA builds.** Prerendering stores each page's payload next to its HTML, so a static page hydrates
  from build-time data and smooth navigation loads the payload file instead of calling the API; client-only pages
  (`render: "client"`) skip the server step.
- **Security.** The payload is escaped like all embedded JSON (decision 0021); `pick` is recommended for anything
  that is not meant for the browser, and the docs say plainly that everything in the payload is visible to users.
