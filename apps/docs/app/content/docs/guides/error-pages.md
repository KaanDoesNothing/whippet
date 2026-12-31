---
title: Error pages
description: "404.whip and error.whip: where they apply, their props, production and development, and fallbacks."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

Two files in `app/pages` answer requests that went wrong: `404.whip` when there is no page, and `error.whip` when the server failed. Both render inside their layouts and can be placed in any folder: the deepest one whose folder matches the start of the URL answers.

::Sample(name="framework/app/pages/error")

## How it works

### 404.whip

It answers a URL that matches no page, a `notFound()` from a `@route` load, and `params` that do not match their schema. It receives no props. See [Pages and routing](/guides/routing).

### error.whip

It answers `500` when a load, a component or a route throws an error that is not a redirect or `notFound()`. `examples/site` has one, and a page, `/oops`, that fails on purpose to show it:

::Snippet(file="examples/site/app/pages/error.whip")

### Fallbacks

- Without `error.whip`, production answers with a small built-in page that shows the id, and development keeps Elysia's own answer.
- When `error.whip` throws itself, the built-in page answers, so an error page can never loop.
- Middleware does not run for error pages.

### Server routes

Under `/api` errors are JSON instead: `{ "status": 500, "error": message, "id": id }`, with the same rules for the message. See [Server routes](/guides/server-routes).

## Options

`error.whip` receives three props:

- `status`: `500`.
- `message`: in production, a generic sentence. In development, the error's name and message. The stack stays in the terminal.
- `id`: a random id. The error is passed to the `onError` option with the same id, so a visitor who reports it gives you something to search the logs for.

`404.whip` receives no props.

## Security

::Callout(title="Keep secrets out of messages" tone="warning")
  Development shows the error's message on the page. Production never does, but a message written for logs, such as one with a database address, should still leave out secrets: logs travel further than you expect.

## Limits

- `error.whip` is not a route: a page at `/error` needs another name.
- Middleware does not run for error pages, so they cannot rely on what middleware adds to `ctx`.
