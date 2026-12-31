---
title: Storage
description: "Key-value storage of JSON values with time to live, on memory, files, SQLite or Redis: ctx.storage and storage()."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Storage keeps small JSON values under string keys, with an optional time to live. Every app has it: `ctx.storage` in routes, `@route` loads and components, and `storage()` from `whippet-lang/storage` everywhere else. By default it lives in memory; mount files, SQLite or Redis where values must survive a restart or be shared between servers.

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

The Redis driver uses the Redis client built into Bun, so it needs no package. A driver object of your own (`get`, `set`, `has`, `remove`, `keys`, `clear`) works as a mount too; `memoryDriver()`, `fsDriver()`, `sqliteDriver()` and `redisDriver()` are exported for code that builds storage itself with `createStorage()`.

Server-side sessions can live in storage: `session: { store: storageSessionStore(() => storage("sessions")) }` with a `sessions` mount on Redis keeps sessions on every server.

## Security

- File names are made from keys with an encoding that only produces `a-z`, `0-9`, `-` and `_`, so no key can reach outside the `fs` folder, whatever it contains: `..`, a drive letter or a device name like `con`.
- Storage is server-side. Nothing in it reaches the browser unless your code sends it.
- `ctx.storage` is the whole storage, not a per-visitor space. Put the visitor's id in keys that belong to one visitor, and never build a key from input without thinking about which keys that input could name.

## Limits

- The memory driver forgets everything on restart and is not shared between processes. It drops the least recently used entry beyond `max`.
- Values are JSON: a `Date` comes back as a string.
- Very long keys can exceed the file system's path limit with the `fs` driver.
- Storage is not a database: there are no queries, transactions or indexes. Use SQLite for data you query.
