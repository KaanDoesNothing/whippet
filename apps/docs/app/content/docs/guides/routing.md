---
title: Pages and routing
description: File names as URLs, params and query schemas, loads, notFound, 404.whip, catch-alls and route order.
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Every .whip file under `app/pages` is a page. Its path is its URL: there is no route table to keep in step. The examples on this page come from `examples/site` in the repository, which is type-checked and tested on every change.

::Snippet(file="framework/project.txt")

`whippet dev` serves this folder. An existing Elysia app mounts the same pages with `whippet({ pages: "./app/pages" })`; see [adding Whippet to an existing app](/guides/existing-app).

## How it works

### File names and URLs

| File | URL | Notes |
| --- | --- | --- |
| `index.whip` | `/` | `users/index.whip` is `/users` |
| `about.whip` | `/about` |  |
| `users/[id].whip` | `/users/:id` | A folder can be a parameter too: `[org]/settings.whip` |
| `docs/[...slug].whip` | `/docs/*` | A catch-all: `params.slug` is the rest of the path, decoded. Only as a file name. |
| `_layout.whip` | none | Wraps every page in its folder and below. See [layouts](/guides/layouts). |
| `404.whip` | none | The not-found page for its folder and below |
| `_card.whip`, `notes.txt` | none | Files starting with `_` are private components; other files are ignored |

- Static names may use letters, digits, `-`, `_`, `.` and `~`. Parameter names are identifiers.
- Two files for the same URL, such as `about.whip` and `about/index.whip`, or `[id].whip` and `[slug].whip` in one folder, stop the server at startup with a message naming both.
- The folder must be named `pages`. `@route` is only allowed in files inside a `pages` folder ([WHIP3005](/errors/whip3005)), so a pages folder with another name could never load data.

### Which page wins

When several pages could match, static segments come before parameters, and parameters before catch-alls, compared segment by segment. So `/users/me` is `users/me.whip` even though `users/[id].whip` also matches, and `/docs/intro` only reaches `docs/[...slug].whip` when there is no `docs/intro.whip`. Routes added in `app/server.ts` follow the same rule: `/api/health` beats a catch-all page.

A file in `public/` wins over every page: `public/robots.txt` is served at `/robots.txt` as it is.

### Loading data with @route

A page loads what it needs in `@route`, between `@props` and `@server`:

::Snippet(file="examples/site/app/pages/users/[id].whip")

- `params:` and `query:` take a schema written with Elysia's `t`. Values are converted first, so `"42"` becomes `42` for `t.Integer()`, and defaults are applied. Each may appear once ([WHIP2008](/errors/whip2008)).
- Without a schema, `params` and `query` are still there, as the strings Elysia passes.
- `load name = expression` lines run in order. Each is awaited, and each sees the ones before it. The template sees every load by name, with its type.
- The built-ins are `ctx` (the request's context, with `ctx.session`), `t`, `redirect(url)` and `notFound()`. The last two throw, so `findUser(params.id) ?? notFound()` reads naturally and the load's type is never `undefined`.

`whippet check` types all of it: `params.id` above is a `number`, `query.tab` is `"profile" | "posts" | undefined`, and `user` is a `User`.

### Bad addresses

| Request | Answer |
| --- | --- |
| `/users/abc`: params fail their schema | 404, with the nearest `404.whip`. The address names no page, just like `/users/999`. |
| `/users/1?tab=secret`: the query fails its schema | 400 with a short built-in page. The page exists; the request is malformed. |
| `/users/1?utm_source=mail`: an extra query parameter | 200. Extra properties are allowed, so tracking parameters never break a page. |
| `/users/999`: a load calls `notFound()` | 404, with the nearest `404.whip` |
| `/nowhere`: no page matches a GET | 404, with the nearest `404.whip` |

The nearest `404.whip` is the one in the deepest folder whose name matches the start of the URL, rendered inside its layouts. Without one, a short built-in page is used:

::Snippet(file="examples/site/app/pages/404.whip")

Requests other than GET and HEAD that match nothing keep Elysia's own answer, so an API client is not sent HTML.

### A catch-all page

::Snippet(file="examples/site/app/pages/docs/[...slug].whip")

`/docs/guide/routing` renders "You asked for guide › routing." The rest of the path is decoded, so check it before using it as a file name.

### Redirects

`redirect("/login")` in a load answers 303 with that location. It takes a path, a relative URL or an absolute `http` or `https` URL. In Elysia routes, `throw redirect(url)` with `redirect` from `whippet-lang` does the same, and `throw notFound()` renders the 404 page.

### How pages load

Routes are registered at startup, so a bad file name stops the server at once. Each page module is imported on its first request and kept, so startup stays fast and a template with an error only breaks its own page. `whippet dev` restarts the app on every change, so you always see the current files.

## Options

| Option or line | What it does | Example |
| --- | --- | --- |
| `pages` in the config | The folder of pages, `app/pages` by default | `pages: "./app/pages"` |
| `params:` in `@route` | A `t` schema for the URL parameters | `params: t.Object({ id: t.Integer() })` |
| `query:` in `@route` | A `t` schema for the query string | `query: t.Object({ tab: t.Optional(t.String()) })` |
| `load name = ...` in `@route` | Loads a value the template sees by name | `load user = findUser(params.id) ?? notFound()` |

## Security

- Paths in `public/` are checked before a file is opened: encoded slashes, `..`, hidden files such as `.env` and Windows device tricks are refused, and symbolic links may not point outside the folder.
- `redirect()` refuses other schemes and protocol-relative URLs such as `//evil.example`, so a target built from user input cannot become a `javascript:` link or leave the site by accident.
- A catch-all parameter is decoded, so check it before using it as a file name.

## Limits

- Pages are rendered without props, and `whippet check` does not yet report a required prop in a page.
- Two files for the same URL stop the server at startup.
