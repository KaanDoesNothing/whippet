# 0753: Read replicas

**Status:** accepted, 2026-12-31. Part of [0750](0750-data-performance.md).

## Decision

`defineData({ url, replicas: [url, ...], replicaLag? })`, Postgres only. The data object's driver becomes a router
over a primary driver and one driver per replica.

- **What is a read.** A statement that starts with `SELECT` or `WITH` (after comments) and has, outside string
  literals and quoted names, no `FOR UPDATE`/`FOR SHARE`/`FOR NO KEY UPDATE`/`FOR KEY SHARE`, no `INTO`, no
  `INSERT`/`UPDATE`/`DELETE`/`MERGE`/`TRUNCATE`/`COPY`/`LOCK` (data-changing `WITH`), no call to advisory lock
  functions, `nextval`, `setval`, `set_config`, `pg_notify`, `lo_*` or transaction id functions, and no second
  statement. The classification is by text so raw SQL is routed too; a misjudgement errs towards the primary.
- **Where things go.** Reads take turns over the healthy replicas (round-robin). Writes, `exec` (migrations, DDL),
  `db.transaction` (everything inside it, reads included), migrations and `whippet db` go to the primary. Locks of
  `lock()` live in the storage driver (0701), not here; advisory lock calls through `db.sql` are writes by the rule
  above. `db.primary` is the same data object bound to the primary only.
- **Health.** A read that fails on a replica with a connection error (`ERR_POSTGRES_CONNECTION_*`, `ECONNREFUSED`,
  ...) or a shutdown state (`57P01`–`57P03`, `53300`) takes the replica out and runs again on the primary; it is
  checked again with `SELECT 1` after 1 s, doubling to 30 s, without blocking any query, and comes back once it
  answers. One warning is logged when it goes and one line when it is back. A read refused as `25006` (read-only
  transaction: the classification was wrong) or cancelled as `40001` (conflict with recovery on a hot standby) runs
  again on the primary without taking the replica out. Other SQL errors are thrown as they are.
- **`replicaLag`.** The most a replica may trail the primary. When set, each replica in use measures its lag every
  5 s in the background with `pg_last_xact_replay_timestamp()` (0 when it has replayed everything it received, or
  when it is not a standby), and a replica further behind is skipped until a later check finds it caught up. Without
  `replicaLag` the lag is not measured.
- **Telemetry.** Each query span gets `whippet.db.node` (`primary`, `replica 1`, ...), `server.address` and
  `server.port`, never the user or password. Metrics keep their attributes (no per-node series).
- **When nothing connects.** Pools open on first use, as before (0550).

## Not chosen

- **A `replica` property on each query** (`db.users.onReplica()`): the routing rule covers builder and raw SQL, and
  `db.primary` is the one override needed (reading fresh data written elsewhere).
- **Weighted or least-connections balancing:** round-robin over pools that each keep `max` connections spreads
  evenly enough for equal replicas.
- **Synchronous health checks before a read:** they would add a round trip to every read after an outage. A read that
  fails on a replica is retried on the primary instead, which reads cannot be hurt by.
