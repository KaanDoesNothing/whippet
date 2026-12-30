# 0210: Server routes in `app/api`

**Status:** accepted, 2026-12-30. Implements item 1 of [after milestone 9](../plans/after-milestone-9.md). Builds on
[0111](0111-file-routes.md) (file routes) and [0121](0121-app-server-ts.md) (`app/server.ts`).

## The problem

A fresh project could only add JSON endpoints in `app/server.ts`, one Elysia route at a time. Nuxt-style frameworks
give each endpoint a file. Whippet should do the same with the naming rules pages already have, so there is one
mapping from files to URLs to learn.

## Decision

`app/api/**/*.ts` are server routes. The plugin option is `api` (`whippet({ api: "./app/api" })`), and `createApp`
mounts `app/api` when it exists, as it does for `app/pages`.

| File                      | Route            |
| ------------------------- | ---------------- |
| `api/health.ts`           | `/api/health`    |
| `api/users/index.ts`      | `/api/users`     |
| `api/users/[id].ts`       | `/api/users/:id` |
| `api/files/[...path].ts`  | `/api/files/*`   |
| `api/_db.ts`, `x.test.ts` | none             |

- **The base is `/api`, and the directory must be named `api`.** The two options were "always `/api`" and "the
  file path verbatim". With a fixed directory name they are the same thing: the URL is the file's path under `app/`.
  Requiring the name, as `pages` is required (0111), keeps that true for a drop-in app whose directory lives
  elsewhere (`api: "../site/app/api"`), and means nobody has to look up a prefix option. A `routes/` directory
  for non-`/api` endpoints is not added; `app/server.ts` covers those.
- Names, parameters, catch-alls, route order and the duplicate check are exactly those of pages (the scan reuses
  `segmentOf`, `pathOf`, `shapeOf` and `compareSegments` from `src/router/scan.ts`). Only `.ts` files are routes;
  files starting with `_` or `.`, `.d.ts`, `.test.ts` and `.spec.ts` are not.
- **A page under `/api` stops startup** when both are mounted (`pages/api/x.whip`): `/api` is the server routes'
  namespace, with JSON errors, and a page there would be answered by the wrong error handler.

## Handlers

A module exports one handler per method: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`. `HEAD` is answered by
`GET` (Elysia drops the body). A handler is a plain function, which receives an `ApiContext`, or a `defineRoute`
result with schemas ([0211](0211-define-route-and-validation.md)).

- The answer: a `Response` is sent as it is; `undefined` is `204 No Content`; anything else is `Response.json()`.
  A string is JSON too (`"text"`), so every success answer of a server route is JSON unless it says otherwise.
- Every method above is registered for every route, because modules are imported lazily (0111: `whippet()` stays
  synchronous) and the plugin cannot know what a file exports before its first request. A method the module does
  not export is `405` with `Allow`; `OPTIONS` without a handler is `204` with `Allow`.
- `ApiContext` has `request`, `url`, `params`, `query`, `body`, `ctx` (the resolved context, as in `@route`),
  `session`, `headers` (added to the response) and the throwing built-ins `redirect()` and `notFound()`. `ctx`
  rather than Elysia's `whippet` because a route module is Whippet code, like `@route`.
- A module that exports no handler, or a method export that is not a function or route, is a `TypeError` on the
  first request (JSON 500, with the message in development).

## JSON everywhere under `/api`

Once an app has an `api` directory, every error under `/api` is JSON `{ "status": ..., "error": ... }`, including
paths no route matches (`/api` and `/api/*` fallbacks, which lose to every real route) and errors from Elysia routes
an app adds under `/api` itself. An API client never receives the HTML 404 page. See
[0213](0213-error-pages.md) for 500s.

## Not done

- No per-route body size limit beyond Elysia's; no streaming helpers; no typed client (`treaty`-style) for the
  routes, because the router builds them at runtime rather than through Elysia's type chain.
- `whippet check` does not look at route modules; `tsc` checks them as ordinary TypeScript.
