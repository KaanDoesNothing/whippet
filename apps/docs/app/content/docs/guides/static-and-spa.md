---
title: Static and SPA output
description: "whippet build --static and --static --spa: prerendered pages with their data, or shells that fetch in the browser, a 200.html fallback, and host rewrites."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Whippet renders on the server by default. Two builds need no server at all: `whippet build --static` writes every page with its data as it was at build time, and `whippet build --static --spa` writes every page as a shell whose `fetch` lines load in the browser, like `nuxt generate` with `ssr: false`. Both produce `dist/public`, a folder any static host can serve.

::Snippet(file="framework/spa-build.sh")

## How it works

- **`--static`** prerenders every page (see Prerendering). `fetch` lines run during the build, so each page holds its data and its payload; the browser hydrates from it and fetches only when the URL's inputs change.
- **`--static --spa`** renders every page as a shell: the layout, the head, static markup and the `pending` state of every `fetch` line. A page with route parameters gets one shell at its pattern, such as `posts/[id]/index.html`, with `[id]` where the parameter goes.
- **Fallback.** `404.html` and `200.html` carry a table of those patterns. When a host answers a deep link such as `/posts/42` with the fallback, smooth navigation loads the shell of `/posts/:id`, keeps the URL, and gives the page `params.id = "42"`. The page's `fetch` line then loads post 42.
- **Navigation** is on in SPA builds, so moving between shells never reloads the page.
- **`apiBase`.** Relative `fetch` URLs are joined to `runtimeConfig.public.apiBase`; set `WHIPPET_PUBLIC_API_BASE` when you build. The backend can be another Whippet app's `app/api` routes or any JSON API that allows your site's origin with CORS.

::Snippet(file="framework/spa-dist.txt")

## Options

| Where | Setting | Effect |
| --- | --- | --- |
| CLI | `--static` | Prerender everything, with data from build time. |
| CLI | `--static --spa` | Every page as a shell, with `200.html`; turns `navigation` on unless the config turns it off. |
| `routeRules` | `{ render: "client" }` | On a server, matching pages render only their shell; their `fetch` lines run in the browser. |
| `routeRules` | `{ ssr: false }` | The same, with Nuxt's name. `ssr: true` is `render: "server"`. |
| `runtimeConfig.public` | `apiBase` | Where relative `fetch` URLs go. |
| `fetch` | `origins` | Other origins `fetch` lines may call. |

## Server parts

`--static` refuses a project with parts that need a server, before it builds anything, and lists each one with what the static site would lose:

- `app/server.ts`: the routes, plugins and hooks it adds.
- Server routes under `app/api`, of any method: a form or `fetch` that calls one gets the host's 404.
- Middleware (`app/middleware`, `_middleware.ts`): it runs while prerendering, but on no visitor's request.
- The server routes, middleware and Elysia plugins that a module adds, named with the module.

When the site is meant to work without them, such as a blog whose newsletter form only works on the full server build, build with `whippet build --static --without-server`. The build prints the same list and goes on. The app still runs while prerendering, so a GET path of a server route or plugin that is listed in `prerender.routes`, such as `/feed.xml`, is written as a file (see [prerendering](/guides/prerendering#feeds-and-other-files)). Live components (`@server`) always fail the build: their controls would be broken.

While `--static` prerenders, `Bun.env.WHIPPET_STATIC` is `"1"`, so a page can show something else in place of a form that posts to a server route, such as an email address:

::Snippet(file="examples/magazine/app/edition.ts")

## Hosting

Serve `dist/public`. The host must answer a path it has no file for with `200.html`, status 200 (or with `404.html`, which works too but logs a 404):

- `bunx serve --single dist/public` for a quick check.
- Netlify and Surge use `200.html` by themselves. GitHub Pages uses `404.html`.
- Caddy, as in the docs' own image (decision 0490), with the fallback and a policy that allows the API:

::Snippet(file="framework/caddy-spa.txt")

- nginx: `try_files $uri $uri/index.html /200.html;`.

## Security

- The pages are files, so the host sends the headers. The build writes the security headers and policy `whippet start` would send to `dist/public/_headers`, one block for every path, which Netlify and Cloudflare Pages read. Other hosts ignore it (and serve it as a file, which is harmless): copy those headers into their config. Route rule `headers` and the `sandbox` policy `whippet start` sends with SVG files are not in it. Add your API's origin to `connect-src`.
- A `_headers` file of your own in `public/` is kept as it is.
- In a `--static` build the payload holds what the API returned at build time, visible to anyone. Use `pick`, as for any `fetch` line.

## Limits

::Callout(title="Shells do not know their parameters on the server" tone="warning")
  A shell is rendered once, with `[id]` in place of each parameter. Use route parameters in browser code, such as a `fetch` URL, where the browser fills them in. Text the server renders from `params` shows the placeholder, and a `params` schema must accept text such as `[id]` (`t.String()`), or the build fails.

- Pages that need sessions, actions or live components still need a server; `--static` refuses projects with server routes, middleware, `app/server.ts` or `@server`, and `--without-server` builds without all but `@server`.
- Query strings are not filled into shells: read the query in browser code, or keep it in client state.
- Pages rendered for the browser only are blank to search engines and link previews until their data loads; prefer `--static` for public content.
