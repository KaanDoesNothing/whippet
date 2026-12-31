---
title: Context reference
description: "Every field of ctx: session, config, storage, flags, email, log and signal, where ctx comes from, and how the user and the locale are read."
imports:
  Snippet: ../../../components/Snippet.whip
---

`ctx` is the request's context. `@server` blocks, `@route` loads, server routes, middleware, socket upgrades and the plugin's `identity` all receive the same object: the fields your `context` option returns, plus the fields Whippet adds. Its type is `ResolvedContext` from `whippet-lang`.

::Snippet(file="framework/context-fields.ts")

## Fields Whippet adds

| Field | Type | From | What it is |
| --- | --- | --- | --- |
| `ctx.session` | `SessionHandle` | `session` | The request's session: `data`, `id`, `set()`, `clear()`, `regenerate()`. Without the option, `data` is always `null`. See [sessions](/guides/sessions). |
| `ctx.config` | `RuntimeConfig` | `runtimeConfig` | The runtime config, with environment overrides. `ctx.config.public` is what the browser may see. See [runtime config](/guides/runtime-config). |
| `ctx.storage` | `Storage` | `storage` | The app's key-value storage: `get`, `set` (with `maxAge`), `remove`, `keys`, and `at(prefix)`. See [storage](/guides/storage). |
| `ctx.flags` | `Flags` | `flags` | The request's feature flags as booleans, decided once per request. See [feature flags](/guides/feature-flags). |
| `ctx.email` | `Mailer` | `email` | The app's mailer: `send(Component, props, { to })` and `sendMessage({ to, subject, html })`. Reading it without the option throws a message that says what to add. See [email](/guides/email). |
| `ctx.log` | `Logger` | `logging` | The app's logger with the request id on every record, the id error pages show. See [logging](/guides/logging). |
| `ctx.signal` | `AbortSignal` | always | Aborts when the client disconnects, and on a streamed page when its reader stops or the page is complete while a deferred load still runs. `reason` is an `AbortError` whose message says which. Pass it to `fetch`, `db.withSignal()` and other slow calls. See [cancellation](/guides/streaming#cancellation). |

These fields are not enumerable: spreading `ctx` or sending it to the browser never copies them. `session`, `config` and `storage` are reserved: a `context` option that returns a field of that name fails with `whippet: context: ...`. `flags` and `email` are reserved only when their option is set, and a `log` or `signal` field of your own replaces `ctx.log` or `ctx.signal`.

`ctx.signal` is made the first time it is read, so a request that never reads it pays nothing for it. An abort it causes is not a server error: while the request's signal is aborted, an `AbortError` is not logged and renders no error page. In a test, `testContext()` gives a signal that never aborts; pass `context: { signal }` to control it.

## What is not on ctx

Some values of the request are read with a function instead, so the same call works in templates, server routes and helpers:

| Value | Read it with | From |
| --- | --- | --- |
| The signed-in account | `currentUser(ctx)`, `requireUser(ctx)` | `whippet-lang/accounts` |
| The locale and messages | `locale()`, `t(key, params)`, `localePath(path)` | `whippet-lang/i18n` |
| Who may do what | `can(ctx, ability, subject)`, `authorize(ctx, ability, subject)` | `whippet-lang/accounts` |

`t()` and `locale()` read the current request through `AsyncLocalStorage`, so they need no argument. `currentUser` takes `ctx`, because the account is part of the request's context.

## Your own fields

The `context` option adds fields of your own, such as the user of an app without the `accounts` option. The admin example declares `ctx.user` on the `Context` interface and fills it in `context`:

::Snippet(file="examples/admin/server.ts")

## Contexts outside a request

Jobs, tasks and listeners run without a visitor, so they get a smaller context with the same names: `storage`, `config` and `log`.

| Where | Receives | Fields |
| --- | --- | --- |
| `defineJob({ run })` | `run(payload, ctx)` | `storage`, `config`, `log` (with `job` and `jobId`), `id`, `name`, `attempt`, `maxAttempts`, `queue`, `signal` |
| `defineTask({ run })` | `run(event)` | `storage`, `config`, `log` (with `task`), `name`, `payload`, `scheduledTime` |
| `defineListener(event, handler)` | `handler(payload, ctx)` | `event` |

## Limits

- `ctx` is built once per request. A field computed in `context` runs on every request, so keep it cheap or make it lazy with a getter.
- `ctx.flags` decides each flag on first read; a flag read later in the request keeps that value.
