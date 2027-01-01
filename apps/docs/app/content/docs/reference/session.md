---
title: whippet-lang/session
description: sqliteSessionStore, postgresSessionStore, memorySessionStore, custom session stores and the session types.
imports:
  Snippet: ../../../components/Snippet.whip
---

The server-side session stores and the types of the `session` option. The default store, an encrypted cookie, needs no import: `session: {}`. [Sessions and sign-in](/guides/sessions) explains when to use which.

## sqliteSessionStore(db, options?)

Keeps sessions in a `bun:sqlite` database, so they survive restarts and can be ended at once: delete a row and that session is gone.

::Snippet(file="framework/config-sqlite.ts")

- Creates its table when missing: `id` (the SHA-256 hash of the cookie's token, so the database never holds a usable token), `data` (JSON) and `expires_at` (milliseconds), with an index on `expires_at`.
- `options.table` names the table: letters, digits and `_`, default `whippet_sessions`.
- Expired rows are never returned, and are deleted at most once a minute when a session is written. `store.cleanup()` deletes them now.

## postgresSessionStore(db, options?)

Keeps sessions in Postgres, through the app's `defineData({ url: "postgres://..." })` object, so every process and machine on that database shares them. It behaves as `sqliteSessionStore` does:

::Snippet(file="framework/config-postgres-accounts.ts")

- Creates its table on first use, with the same columns (`data` is `jsonb`, `expires_at` a `bigint`). Processes that start together take an advisory lock, so only one creates it.
- `options.table` names the table: letters, digits and `_`, at most 50, default `whippet_sessions`.
- Expired rows are never returned, and are deleted at most once a minute when a session is written. `await store.cleanup()` deletes them now.
- A SQLite data object is refused with a `TypeError`: use `sqliteSessionStore(db.sqlite)` there.

## memorySessionStore()

Keeps sessions in a `Map` in the process. They are lost on restart and not shared between processes, so it is for tests and development. `store.size` tells how many sessions it holds.

## A store of your own

Any object with these three methods is a store; each may return a promise:

::Snippet(file="framework/custom-store.ts")

- `get(id)` returns `{ data, expiresAt }`, or `null` or `undefined` when there is none. Sessions past `expiresAt` are ignored even when a store returns them, so a store that keeps stale rows cannot extend a session.
- `set(id, session)` stores it; `expiresAt` is a Unix time in milliseconds, handy for a database's own expiry.
- `delete(id)` removes it.
- `id` is already a hash of the cookie's token. Data has been through `JSON.stringify`, so a store may keep it as text.

## Types

| Type | What it is |
| --- | --- |
| `SessionOptions` | The `session` option: `store`, `maxAge`, `rolling`, `cookieName` |
| `SessionStore` | A store: `get`, `set`, `delete` |
| `PostgresDatabase` | What the Postgres stores take: a `defineData` object with `dialect`, `sql` and `transaction` |
| `PostgresSessionStoreOptions` | `{ table? }` of `postgresSessionStore` |
| `SqlTag` | The type of `db.sql`: a tagged template whose values are bound |
| `StoredSession` | What a store keeps: `{ data: Session; expiresAt: number }` |
| `SessionHandle` | The session of a request: `data`, `id`, `loginPath`, `set`, `clear`, `regenerate` |
| `DurationString` | From `whippet-lang/config`: a whole number and a unit, `"30s"`, `"15m"`, `"8h"`, `"7d"`, `"2w"`. Every duration option takes it. |

`Session` itself, the interface you augment with your fields, is exported from `whippet-lang`.
