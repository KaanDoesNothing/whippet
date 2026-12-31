---
title: Server routes
description: "JSON endpoints as files under app/api: methods, defineRoute with t schemas, status codes and errors."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A server route is a TypeScript file under `app/api` that answers with JSON. The file's path is the URL: `app/api/users/[id].ts` answers `/api/users/:id`. Each file exports one function per HTTP method.

::Snippet(file="framework/app/api/health.ts")

## How it works

### File names

Server routes follow the rules of [pages](/guides/routing), with `.ts` files instead of `.whip` files:

- `api/health.ts` is `/api/health`, and `api/users/index.ts` is `/api/users`.
- `[id]` is a parameter, in a file or a folder name, and `[...path].ts` matches the rest of the path.
- Static names win over parameters, which win over catch-alls. Two files for one URL stop the server at startup.
- Files starting with `_`, such as a shared `_db.ts`, are not routes, and neither are `.test.ts`, `.spec.ts` and `.d.ts` files.

The folder must be named `api`, and its routes are always served under `/api`, so the URL is always the file's path under `app/`. A page under `app/pages/api` stops the server: `/api` belongs to the server routes.

### Methods and answers

A module exports `GET`, `POST`, `PUT`, `PATCH`, `DELETE` or `OPTIONS`. `HEAD` requests use `GET`. What the handler returns decides the answer:

- A value, such as an object, an array or a string: `200` with that value as JSON.
- Nothing (`undefined`): `204 No Content`.
- A `Response`: sent as it is. Use `Response.json(value, { status: 201 })` for another status.

A method the module does not export is answered with `405` and an `Allow` header that lists the ones it does.

The handler receives one object: `request`, `url`, `params`, `query`, `body` (parsed JSON, form fields or text), `ctx` (the request's context, with `ctx.session`, as in `@route`), `session`, `headers` to add to the answer, and `redirect()` and `notFound()`, which throw. Type it with `ApiContext` from `whippet-lang/app`.

### Validation with defineRoute

`defineRoute` takes `t` schemas for `params`, `query` and `body`. They type the handler and are checked before it runs:

::Snippet(file="framework/app/api/users/[id].ts")

- `params` and `query` are converted as in `@route`: `"42"` becomes `42` for `t.Integer()`, and schema defaults apply. Extra query parameters are allowed.
- Invalid `params` are a `404`: the URL names nothing. In development the server log says which part failed and why, without the value. A `pattern` written in a plain string needs doubled backslashes: `"^[\\w-]+\\.png$"`, or write `t.RegExp(/^[\w-]+\.png$/)`.
- `maxBody` sets the largest body this method reads (bytes or `"10mb"`). A larger one is a `413`.
- The `body` is not converted, and properties the schema does not name are removed, so a client cannot set a field you did not ask for. An invalid body is a `422` with an `issues` list of paths and messages. Values are never repeated in it, so a wrong password does not come back in the answer.

### Body size

A server route reads at most `http.maxBody` (`"1mb"` by default) of a body, and form posts (`multipart/form-data` or `application/x-www-form-urlencoded`) at most `uploads.maxRequestSize` (`"16mb"`). A body over the limit is a `413` with `{ "status": 413, "error": "The request body is too large." }`. A request that says its length is refused before a byte is read; one sent without a length (chunked) is read only up to the limit. `defineRoute({ maxBody })` sets a route's own limit.

### Errors are JSON

Once a project has `app/api`, every error under `/api` is JSON with the status in the body, including URLs no route matches:

::Snippet(file="framework/api-responses.txt")

A server error answers `500` with an id. In production the message is generic and the error goes to the `onError` option with that id; in development the message is the error's own. See [Error pages](/guides/error-pages).

### An example

`examples/site` has a user API, and a folder that only signed-in visitors may use. Its `_middleware.ts` is described in [Middleware](/guides/middleware).

::Snippet(file="examples/site/app/api/users/[id].ts")

::Snippet(file="examples/site/app/api/me/index.ts")

### Development and builds

`whippet dev` restarts the app when a route file changes, as it does for pages. A route module is loaded on its first request, so an error in it shows up as a JSON `500` with its message rather than in the error overlay. `whippet build` bundles every server route and middleware in the default folders, `app/api` and `app/middleware`.

An existing Elysia app mounts the same files with `whippet({ api: "./app/api" })`; its own routes keep working next to them. See [Adding Whippet to an existing Elysia app](/guides/existing-app).

## Options

`defineRoute` takes these for each method:

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `params` | a `t` schema | the strings Elysia passes | `t.Object({ id: t.Integer() })` |
| `query` | a `t` schema | the strings Elysia passes | `t.Object({ page: t.Optional(t.Integer()) })` |
| `body` | a `t` schema | the parsed body, unchecked | `t.Object({ name: t.String() })` |
| `maxBody` | bytes or `"10mb"` | `http.maxBody`, `"1mb"` | `"10mb"` |

In the config, `api` names the folder of server routes (`app/api` by default) and `http.maxBody` the default body limit.

## Security

::Callout(title="Cross-site requests are refused here too")
  The plugin's cross-site check covers server routes: a `POST`, `PUT`, `PATCH` or `DELETE` from another site's page is refused with `403` before the handler runs. Requests without browser headers, such as from `curl` or another server, are not affected.

- Properties the body schema does not name are removed, so a client cannot set a field you did not ask for, and values are never repeated in a `422`.
- Middleware runs before validation, so a guard answers before a visitor can learn which ids exist.

## Limits

- Routes you add to Elysia yourself are not covered by `maxBody`: Bun limits their bodies with `maxRequestBodySize` (128 MB by default) in `app.listen({ maxRequestBodySize })`.
- A route module is loaded on its first request, so an error in it shows up as a JSON `500` rather than in the error overlay.
