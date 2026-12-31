# 0165: Prerender output and serving

**Status:** accepted, 2026-12-30. Implements item 4 of [milestone 4](../plans/milestone-4.md) with the choices of
[0164](0164-prerender-entries.md).

## How pages are rendered

After bundling, `whippet build` runs the new `server.js` in a child process with `WHIPPET_PRERENDER=all` (or
`marked` when only `.md` pages ask for it). The bundle builds its app exactly as `whippet start` would, then
requests each page with `app.handle()` instead of listening, writes the results and exits. Running the real bundle
means a prerendered page is exactly what the server would send, and config functions (`routes`) run where
`content()` works. Requests carry no cookies: pages render for a signed-out visitor.

- `200` with `text/html`: written.
- Anything else for a static page or a listed route: an **error**; the build fails and `dist/` is unchanged.
- Anything else for a crawled link: a **warning** that names the linking page, so broken links become visible.

## Where files go

`dist/public/<path>/index.html` (`/` is `dist/public/index.html`), next to the copy of `public/`, so `dist/public`
is a complete static site that any host can serve. A file that already exists there (from `public/`) is never
overwritten: that is an error. Chosen over a separate `dist/static`: one folder to deploy, which the stylesheets
the build extracts (0152) can share.

## Serving

`whippet start` (the built app) answers `GET` and `HEAD` requests **without a query string** from
`public/<path>/index.html` before any route runs (`prerenderedFiles`, reusing the path checks of 0113). Requests
with a query reach the app, because a page may read its query. Development never serves prerendered files.
[0785](0785-headers-on-prerendered-pages.md) moved this into the plugin, after its security headers and route rules,
so a prerendered page carries the same headers as a rendered one.

## Limits

Prerendered pages are the same for every visitor; the guide says to prerender only pages that do not depend on the
session. A URL with and without a trailing slash map to the same file. There is no incremental prerendering.
