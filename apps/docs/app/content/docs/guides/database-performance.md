---
title: Database performance
description: "N+1 query warnings in development and expectNoNPlusOne in tests, Postgres connection pools sized per worker, and read replicas with read-your-writes."
imports:
  Snippet: ../../../components/Snippet.whip
---

Three things decide how a database-backed page performs as traffic grows: how many queries a request runs, how many connections each process keeps, and which server answers the reads. Whippet warns in development when a request runs one query per row, sizes each worker's Postgres pool for you, and sends reads to replicas while writes stay on the primary. It builds on [models](/guides/models) and [queries](/guides/queries).

::Snippet(file="framework/data-replicas.ts")

## How it works

### N+1 warnings

A loop that runs a query for every row of an earlier query is the most common way a page gets slow: 50 users, 51 queries. In development (`whippet dev`, or any run outside production and outside `bun test`), Whippet counts the queries of each request. When one statement shape runs **five or more times with different values** in one request, it logs a warning and adds it to the **Data** and **Problems** tabs of the [DevTools](/guides/devtools):

For the loop below, the warning reads: `N+1 queries: SELECT posts ran 5 times with different values in GET /team (posts.userId) at app/pages/team.whip:4:30. Load them at once: db.users.with("posts")`.

::Snippet(file="framework/data-n-plus-one.ts")

- **The shape** is the statement with its values left out, so `where({ userId: 1 })` and `where({ userId: 2 })` are the same shape, and `IN` lists of any length are too.
- **The advice** names the relation that loads the rows at once: for a lookup by a foreign key, the `hasMany` or `hasOne` with that key; for `find(id)` in a loop, every `belongsTo` that points at the model. Without a fitting relation it suggests one query with a list, `where({ id: [...ids] })`. A loop of inserts suggests `insertMany`.
- **The place** is the first line of your code that ran the query, such as an `@route` load in a `.whip` file.
- Running the same query with the same values again is not reported; that is a job for [`cached()`](/guides/caching-and-route-rules).

In tests, `expectNoNPlusOne(fn)` from `whippet-lang/test` fails with the same message. Requests handled inside it, such as `app.handle(...)` of [`createTestApp`](/guides/testing), are counted one by one.

::Snippet(file="framework/data-n-plus-one-test.ts")

### Connection pools

Each process keeps a pool of Postgres connections per server: queries share them, and `db.transaction` borrows one for its whole run. `pool` sets the pool of the primary and of each replica.

- **`max`** is per process. With `whippet start --workers 4` there are four pools per server. Keep `max × workers × machines` below the server's `max_connections` (100 by default), leaving room for migrations, `psql` and other clients.
- **The default `max`** follows the worker count: 10, or 80 connections shared out between the workers (`WHIPPET_WORKERS`), never fewer than 2. With 16 workers that is 5 each.
- Idle connections close after a minute, and connections are replaced after 30 minutes, so a busy hour does not keep its peak number of sessions open, and connections spread over servers again after a failover. Neither ever interrupts a query or a transaction.
- The Postgres [storage driver](/guides/storage) and real-time broker keep connections of their own; count them too.

### Read replicas

With `replicas`, reads take turns on the replicas and everything else goes to the primary:

- **Reads** are statements that start with `SELECT` or `WITH` and change nothing: no `FOR UPDATE` or `FOR SHARE`, no `INTO`, no data-changing `WITH`, no advisory locks or sequences. This covers the query builder and `db.sql` alike.
- **Writes, transactions and migrations** go to the primary. Inside `db.transaction`, every query runs on the primary, reads included.
- **Read-your-writes.** After a request writes, the rest of that request reads from the primary. A live action that saves and re-renders always shows what it saved.
- **`db.primary`** is the same `db` bound to the primary. Use it for a read that must see a write made elsewhere: in another request (a form that redirects), a job or a script.
- **Health.** A replica that cannot be reached is skipped, its reads run on the primary, and it is tried again after 1 second, then 2, up to 30, until it answers. The log says when it goes and comes back.
- **`replicaLag`** is how far a replica may trail the primary. When set, each replica's lag is checked every 5 seconds and a replica further behind is skipped until it catches up.
- **Traces.** Each query's [span](/guides/observability) says which server answered: `whippet.db.node` is `primary` or `replica 1`, with `server.address` and `server.port`.

## Options

| Option             | Type                    | Default                               | Example                         |
| ------------------ | ----------------------- | ------------------------------------- | ------------------------------- |
| `pool.max`         | number                  | 10, less with many workers            | `pool: { max: 20 }`             |
| `pool.idleTimeout` | duration or `false`     | `"1m"`                                | `pool: { idleTimeout: "5m" }`   |
| `pool.maxAge`      | duration or `false`     | `"30m"`                               | `pool: { maxAge: "1h" }`        |
| `pool.timeout`     | duration                | `"10s"`                               | `pool: { timeout: "3s" }`       |
| `replicas`         | `string[]`              | none                                  | `replicas: [Bun.env.REPLICA!]`  |
| `replicaLag`       | duration                | not checked                           | `replicaLag: "2s"`              |
| `expectNoNPlusOne` | `(fn, { threshold }) => Promise` | threshold 5                  | `expectNoNPlusOne(() => load())` |

Durations are seconds or strings such as `"30s"`, `"5m"` and `"1h"`. `pool`, `replicas` and `replicaLag` apply to Postgres; with SQLite they stop startup with a message.

## Limits

- The N+1 check runs only in development and in `expectNoNPlusOne`; production pays one boolean check per query.
- After a write, only the **same request** reads from the primary. The next request (after a redirect) may read a replica that has not caught up yet; read with `db.primary` where that matters. Jobs and scripts have no request, so they read from replicas: use `db.primary` there.
- All replicas get the same pool settings.
- Whippet's tests route to a second connection URL of the same server; replication itself, its lag and a standby's cancelled reads are not tested against a real replica.
- Behind PgBouncer in transaction mode, prepared statements must be turned off, which `defineData` does not expose yet.
