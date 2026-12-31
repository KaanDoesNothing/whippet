# 0702: Locks and counters in the storage drivers

**Status:** accepted, 2026-12-31. Part of [0701](0701-lock.md) and [0705](0705-shared-rate-limits.md).

`StorageDriver` gets three optional members, so custom drivers keep working:

- `shared?: boolean`: other processes see the same values (SQLite with a file, Redis, Postgres).
- `acquire?(key, ttl)`: resolves a `DriverLease` `{ fence, renew(ttl), release() }`, or `null` when the lock is held.
- `increment?(key, window)`: one atomic count in a fixed window, resolving `{ count, resetAt }`.

| Driver   | Lock                                                                                                                 | Counter                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| memory   | a `Map` of holders, apart from the LRU entries, so cached pages never evict a lock                                   | a `Map`, swept once per window                                                          |
| sqlite   | a row in `<table>_locks`, taken in `BEGIN IMMEDIATE` after deleting expired rows; a one-row fence table              | one `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`                                    |
| redis    | `SET key token NX PX ttl`; release and renewal compare the token in a small `EVAL` script; `INCR <base>#locks-fence` | `INCR`, `PEXPIRE` when it opened the window, `PTTL` (repairs a key left without expiry) |
| postgres | `pg_try_advisory_lock` on a reserved connection (0703)                                                               | `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`                                        |
| fs       | none: throws `the fs driver cannot hold locks. Mount ... at "locks"`                                                 | none: rate limits count in the process                                                  |

- **Lua in the Redis driver.** 0573 avoided Lua so the jobs double stays small. A lock's release must delete the key
  only if this holder still owns it; plain commands cannot do that in one step, and `WATCH` is unsafe on a client
  that pipelines other callers' commands. The two fixed scripts (`RELEASE_SCRIPT`, `RENEW_SCRIPT`) are exported so
  a test double can recognise them.
- **SQLite** now sets `busy_timeout = 5000` on every connection, and WAL on files it opens itself, because several
  processes write the same file (locks, counters). The jobs queue already did both (0572).
- The Redis fence counter lives outside `<base>:`, so `keys()` and `clear()` never see or remove it.
