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

Everything else stays as it is: server rendering remains the default and the recommended mode, and pages that
need sessions or live components still need a server.
