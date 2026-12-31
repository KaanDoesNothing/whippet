# 0625: One context, one reference page

**Status:** accepted, 2026-12-31. Part of [0620](0620-public-api-audit.md).

## Decision

`ctx` is `ResolvedContext` everywhere a request is handled: `@server` blocks, `@route` loads, server routes,
middleware, socket upgrades and `identity`. Whippet adds six fields, typed on `ResolvedContext` and hidden from
spreading: `session`, `config`, `storage`, `flags`, `email`, `log`. Each comes from the config key of the same
feature (`session`, `runtimeConfig`, `storage`, `flags`, `email`, `logging`).

Two request values are deliberately not fields:

- **The user** is `currentUser(ctx)` and `requireUser(ctx)` from `whippet-lang/accounts` (0563). The account is
  looked up per request, and apps without `accounts` often have a `ctx.user` of their own from `context`; a
  built-in `ctx.user` would collide with it.
- **The locale** is `locale()`, `t()` and `localePath()` from `whippet-lang/i18n`, which read the request through
  `AsyncLocalStorage` (0293), so templates call `t("key")` without passing `ctx`. The conventions named a
  `ctx.i18n` that never existed; they now name these functions.

Work outside a request gets the same names for what it shares: `JobContext` and `TaskEvent` have `storage`,
`config` and, new here, `log` (the app's logger with `job` and `jobId`, or `task`, on every record, as `ctx.log` has
`requestId`). Listeners get `{ event }` only; a queued listener runs as a job.

## Docs

`/reference/context` lists every field with its type, its config key and a checked sample
(`apps/docs/src/samples/framework/context-fields.ts`), the functions that read the user and locale, the reserved
names, and the background contexts. The jobs and scheduled tasks guides mention `log`.
