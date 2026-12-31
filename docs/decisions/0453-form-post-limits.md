# 0453: The `uploads` option and the form-post size guard

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

`uploads: { storage, maxFileSize = "8mb", maxRequestSize = "16mb", types = images }` in `whippet.config.ts`, checked at
startup in the config error format (`whippet: uploads.types: ...`). Sizes use the shared `parseSize` in
`src/server/size.ts` (bytes, or `"512kb"`, `"8mb"`, `"1gb"`, powers of 1024), which the real-time options use too.

A size limit is a protection, so it is on by default: a global `onRequest` hook answers `413` to a
`multipart/form-data` or `application/x-www-form-urlencoded` request whose `Content-Length` is over `maxRequestSize`,
before Elysia reads a byte. `form.parse(request)` and the upload endpoint also stop reading the stream at their limit,
like the action endpoint ([0182](0182-action-endpoint.md)).

## Chunked posts

A first version answered `411` to form posts without `Content-Length`. Every browser sends one, but requests built
in-process (`app.handle(new Request(...))`, used by tests and by apps) have none, so it broke ordinary use. Such posts
now pass the guard; Bun's `maxRequestBodySize` (128 MB by default) bounds them. Raised in
[0459](0459-gaps-after-forms-and-data.md).

Chunked posts to server routes are limited since [0480](0480-body-limit-of-server-routes.md).
