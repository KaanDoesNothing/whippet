# 0703: A Postgres storage driver

**Status:** accepted, 2026-12-31. No new dependency: Bun's `Bun.SQL`, as the data layer uses (0552).

Postgres advisory locks were asked for (0019), and a lock lives in a storage driver (0701), so storage gets
`postgresDriver({ url, table, sql })`, also `{ driver: "postgres", url, table }` in the config. `url` defaults to
`DATABASE_URL`. A deployment that already has Postgres and no Redis then gets shared storage, locks and rate limits
without another server.

- Values live in `<table>` (`whippet_storage`): `key TEXT PRIMARY KEY, value TEXT, expires_at BIGINT`. Prefix
  queries compare `left(key, n)`, so `%` and `_` are not wildcards. The table and a sequence for fences are created
  on first use under a transaction-level advisory lock: two processes running `CREATE TABLE IF NOT EXISTS` at once
  otherwise make Postgres fail one of them with a unique violation (seen in the tests).
- **Locks are session-level advisory locks** (`pg_try_advisory_lock(bigint)`) on a connection reserved from the pool
  for as long as the lock is held. The key is the first 8 bytes of the SHA-256 of the lock's key. A holder that dies
  loses its connection and with it the lock, so `ttl` does not apply; a renewal checks that the connection still
  answers. Each held lock takes one connection of the pool (Bun's default pool has 10).
- Tested against a real server when `WHIPPET_TEST_POSTGRES_URL` is set (CI has one); there is no double.
