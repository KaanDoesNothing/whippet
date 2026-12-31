# 0508: `whippet build --static --spa`

**Status:** accepted, 2026-12-30. Item 3 of [0014](0014-static-spa-and-client-fetch.md); builds on
[0302](0302-static-build.md). Checked against `nuxt generate` with `ssr: false`, which writes `index.html` and a
`200.html` fallback that boots the app and routes in the browser.

## Decision

`--spa` needs `--static` (exit 2 otherwise). The build runs as `--static` does, with `WHIPPET_SPA=1` for the
prerender pass:

- **Every page is a shell**: page routes run with the client-only flag of [0506](0506-render-client.md).
- **Navigation is on** unless the config says `navigation: false`, so moving between shells never reloads.
- **Pages with parameters** get one shell each, prerendered at their pattern with `[name]` in place of each
  parameter (`/posts/[id]`, a catch-all as `[...]`). The "every page with parameters needs a prerendered URL"
  check of 0302 does not apply.
- **Fallback.** `404.html` (the root not-found page) gets a JSON tag `whippet-spa` with the table
  `[{ pattern: "/posts/:id", shell: "/posts/[id]" }]`, and the same page is written as `200.html`.

## In the browser

Whippet has no client router, and gets none here. Navigation, which already loads pages by fetching their HTML,
learns one thing: when a fetched page (or the page it starts on) has the table and the URL matches a pattern, it
loads that pattern's shell instead, keeps the visitor's URL, and replaces each captured `params.<name>` whose value
is the placeholder `[name]` with the URL's value before the shell connects. A `fetch` URL such as
`` `/posts/${params.id}` `` then loads the right post. A failure leaves the fallback on screen; it never reloads,
which would only load the fallback again.

## Hosting

`dist/public` works on any host that answers unknown paths with `200.html` (Netlify, Surge, `serve --single`,
Caddy's `try_files {path} {path}/index.html /200.html`, nginx's `try_files $uri $uri/index.html /200.html`) or with
`404.html` (GitHub Pages). The guide "Static and SPA output" shows the Caddy configuration of the docs image (0490).

## Limits

- Text the server renders from `params` in a shell shows the placeholder; a `params` schema must accept text such
  as `[id]`, or the build fails with the page's answer. Query strings are not filled in.
- `apiBase` is baked in at build time: set `WHIPPET_PUBLIC_API_BASE` when building.
- Shells are blank to crawlers until their data loads; `--static` without `--spa` is the better fit for public
  content whose data is known at build time.
