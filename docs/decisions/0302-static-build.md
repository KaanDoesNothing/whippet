# 0302: `whippet build --static`: only `dist/public`

**Status:** accepted, 2026-12-30. Item 7 of [after milestone 9](../plans/after-milestone-9.md). Amended by [0920](0920-static-without-server.md): the check lists what modules add, and `--without-server` builds without the server parts.

## Decision

`whippet build --static` is for sites where every route can be prerendered. It first refuses, without building, a
project with anything that needs a server, listing every file and why:

- `app/server.ts` (routes, plugins, hooks);
- server routes under `app/api` (any method, `GET` included, because a static host cannot run them);
- middleware (`app/middleware/*.ts`, `_middleware.ts` under `app/api` or `app/pages`), which runs per request;
- templates with a live component (`@server`), whose actions post to the server.

Then it builds as `whippet build --prerender` does, into `.whippet/static/`, and checks that every page with route
parameters (`[slug].whip`, `[...rest].whip`) got at least one prerendered URL, from `prerender.routes` or a link;
otherwise it fails with the page files and their route patterns. URLs of such a page that were not prerendered are
a 404 on a static host, which the guide says.

On success `dist/` holds only `public/`: the copied static files, every prerendered page, the sitemap when the
config has `site`, `404.html` (the root `404.whip` answer for a path no route can have, written by the prerender
pass when `WHIPPET_STATIC=1`), and the extracted stylesheets copied to `public/<path>/styles/` (the plugin's
`path`, `/_whippet` by default), where the pages link them. Precompressed variants come along. On any failure
`dist/` is unchanged.

## Limits

- Pages that read the session render signed out, as in any prerender (0165); this cannot be detected statically.
- A static host serves the same file whatever the query string; a page that reads its query is the author's call.
- `--static` and `--compile` cannot be combined: a static site has no server to compile.
- The build still starts the app to prerender, so the config's secret must be set while building.
