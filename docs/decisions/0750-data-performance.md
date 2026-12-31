# 0750: Data performance: N+1 warnings, Postgres pools and read replicas

**Status:** accepted, 2026-12-31. Item 3 of [0020](0020-next-wave.md). No new dependency: everything is built on
`Bun.SQL` and `node:async_hooks`.

```ts
// app/db.ts
export default defineData({
  url: Bun.env.DATABASE_URL!,
  replicas: [Bun.env.DATABASE_REPLICA_URL!],
  pool: { max: 10, idleTimeout: "1m", maxAge: "30m" },
  replicaLag: "2s",
  models: { users, posts },
});
```

- **N+1 warnings** (0751): in development, a request that runs one statement shape five or more times with
  different values gets one warning in the log and a row in the DevTools Data and Problems tabs, with the relation
  to load at once (`db.users.with("posts")`) and the line of app code that ran it. `expectNoNPlusOne(fn)` in
  `whippet-lang/test` fails a test the same way.
- **Pools** (0752): `pool: { max, idleTimeout, maxAge, timeout }` for the primary and each replica, with a default
  `max` that shrinks with the number of workers.
- **Read replicas** (0753): `replicas: [url, ...]` take reads in turn; writes, transactions, locks and migrations go
  to the primary; after a write, the rest of that request reads from the primary (0754). `db.primary` always reads
  from the primary. Spans say which server answered.

## Records

0751 the N+1 check, 0752 pools, 0753 replica routing and health, 0754 read-your-writes and the request scope,
0755 the `pool.maxAge` name, 0759 tests and gaps.
