---
title: Storage
description: "Key-value storage of JSON values with time to live, on memory, files, SQLite, Redis or Postgres: ctx.storage, storage() and lock()."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Storage keeps small JSON values under string keys, with an optional time to live. Every app has it: `ctx.storage` in routes, `@route` loads and components, and `storage()` from `whippet-lang/storage` everywhere else. By default it lives in memory; mount files, SQLite, Redis or Postgres where values must survive a restart or be shared between servers.

This server route counts visits:

::Snippet(file="framework/app/api/visits.ts")

## How it works

Keys are strings with `:` between parts, such as `data:visits`. A `/` counts as a `:`, so `data/visits` is the same key. Values are anything JSON can hold: objects, arrays, strings, numbers, booleans and `null`. A function or `undefined` is refused; use `remove()` to delete a key.

| Method                     | What it does                                                         |
| -------------------------- | -------------------------------------------------------------------- |
| `get(key)`                 | The value, or `null` when there is none or it expired.               |
| `set(key, value, { maxAge })` | Stores a value; `maxAge` is seconds or a string such as `"15m"`.        |
| `has(key)`                 | Whether there is a value.                                            |
| `remove(key)`              | Deletes it.                                                          |
| `keys(base?)`              | Every key, or every key under `base`, sorted.                        |
| `clear(base?)`             | Deletes every key, or every key under `base`.                        |
| `at(base)`                 | The same storage seen from `base`: `at("data").get("visits")`.       |

`get` takes a type parameter, `ctx.storage.get<number>("data:visits")`. It is not checked: storage returns what was stored.

Outside a request, in a task or a plain module, `storage(base)` returns the app's storage seen from `base`:

::Snippet(file="framework/storage-anywhere.ts")

Before an app is created, `storage()` is a memory storage of its own, so scripts and tests work without setup.

## Options

The `storage` option mounts a driver at a key prefix. Keys under `cache:` then live in the `cache` driver, and so on; keys no mount claims stay in memory.

::Snippet(file="framework/config-storage.ts")

| Driver   | Options                                       | Keeps values                                        |
| -------- | --------------------------------------------- | --------------------------------------------------- |
| `memory` | `max` (default 10,000 entries)                | In this process, until restart. The default.        |
| `fs`     | `base`: a folder, relative to the project     | In one file per key, across restarts.               |
| `sqlite` | `path` (a file or `":memory:"`), `table`      | In a SQLite table, shared by processes on a machine. |
| `redis`  | `url` (default `REDIS_URL`), `base` (prefix)  | In Redis, shared by every server.                   |
| `postgres` | `url` (default `DATABASE_URL`), `table`     | In a Postgres table, shared by every server.        |

The Redis and Postgres drivers use the clients built into Bun, so they need no package. A driver object of your own (`get`, `set`, `has`, `remove`, `keys`, `clear`) works as a mount too; `memoryDriver()`, `fsDriver()`, `sqliteDriver()`, `redisDriver()` and `postgresDriver()` are exported for code that builds storage itself with `createStorage()`.

### Locks

`lock(name, fn, { ttl, wait })` from `whippet-lang/storage` runs `fn` in one process at a time, across every process that shares the storage:

::Snippet(file="framework/lock-usage.ts")

The lock lives in the driver that holds `locks:<name>`: memory locks within one process, SQLite across the processes of one machine, Redis and Postgres (advisory locks) across machines. The `fs` driver cannot hold locks; mount another driver at `locks`. With a shared driver, [scheduled tasks](/guides/scheduled-tasks) and rate limits use it too; see [Scaling](/guides/scaling).

Server-side sessions can live in storage: `session: { store: storageSessionStore(() => storage("sessions")) }` with a `sessions` mount on Redis keeps sessions on every server.

## Security

- File names are made from keys with an encoding that only produces `a-z`, `0-9`, `-` and `_`, so no key can reach outside the `fs` folder, whatever it contains: `..`, a drive letter or a device name like `con`.
- Storage is server-side. Nothing in it reaches the browser unless your code sends it.
- `ctx.storage` is the whole storage, not a per-visitor space. Put the visitor's id in keys that belong to one visitor, and never build a key from input without thinking about which keys that input could name.

## Limits

- The memory driver forgets everything on restart and is not shared between processes. It drops the least recently used entry beyond `max`; held locks and rate-limit counts are kept apart and never dropped.
- A lock with a `ttl` can be held twice for a moment when its holder pauses longer than the `ttl`: store `fence` with your writes where that matters. A Postgres lock takes one pooled connection while it is held.
- Values are JSON: a `Date` comes back as a string.
- Very long keys can exceed the file system's path limit with the `fs` driver.
- Storage is not a database: there are no queries, transactions or indexes. Use SQLite for data you query.
