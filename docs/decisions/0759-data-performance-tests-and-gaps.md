# 0759: Data performance tests and gaps

**Status:** open, 2026-12-31. Part of [0750](0750-data-performance.md). Gaps raised, not decided.

## Tests

`packages/whippet/test/data/`:

- `performance.test.ts`: shapes, advice for each relation kind, stack frames, the warning text,
  `expectNoNPlusOne` (loops of `where`, `find`, raw SQL, inserts and counts; thresholds; identical values; non-JSON
  values), request scopes and `keepDataScope`, the dev log and the DevTools section (limit of 50, clearing), pool
  settings and defaults per worker, `defineData` checks, `db.primary`, the read classifier (17 statements), and the
  router over fake drivers: round-robin, writes/exec/transactions to the primary, read-your-writes per scope, a
  replica going down and coming back with growing waits, `25006`/`40001` retries, SQL errors, `replicaLag`, all
  replicas down.
- `performance-plugin.test.ts`: the plugin's `onRequest` scope with real server routes: `expectNoNPlusOne` around
  `app.handle` names the request, and one query in each of six requests passes.
- `replicas-postgres.test.ts` (with `WHIPPET_TEST_POSTGRES_URL`): span nodes for reads, writes, transactions,
  `db.primary` and an advisory lock call; read-your-writes within a scope and not across scopes; a dead replica
  (port 1) skipped with a warning while the other answers; `max: 2` never exceeded under six concurrent queries; the
  N+1 check with `$n` placeholders. Run on Postgres 17 in Docker on the development machine.

Line coverage: `checks.ts`, `scope.ts`, `pool.ts`, `replicas.ts`, `devtools.ts` 100%; `data.ts` 100% with Postgres.

## Gaps

1. **Replication itself is not tested.** The "replica" in the Postgres tests is the same server under another host
   name, so routing, failover and span tags are real, but lag, a hot standby's `40001` cancellations and
   `pg_last_xact_replay_timestamp()` on a real standby are covered only by fake drivers. A CI job with a streaming
   replica would close this.
2. **Cross-request read-your-writes** (0754): a redirect after a write may read a replica that has not caught up.
3. **Jobs and scripts** have no request scope, so they get no read-your-writes; they must use `db.primary`.
4. **The panel's Data tab** is not covered by unit tests or the DevTools e2e/axe run in this change (memory limits on
   the shared machine); it uses the existing card and button styles.
5. **The N+1 location** is a stack frame: code that queries through helpers in `node_modules` shows the first frame
   outside Whippet, which may be the helper. Template line numbers depend on the `.whip` loader's source maps.
6. **Prepared statements and PgBouncer.** `Bun.SQL` uses named prepared statements by default; behind PgBouncer in
   transaction mode `prepare: false` is needed and is not exposed by `defineData` yet.
7. **Per-replica pool sizes** are not configurable; every server gets the same `pool`.
