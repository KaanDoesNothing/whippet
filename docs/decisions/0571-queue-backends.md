# 0571: Queue backends and leases

**Status:** accepted, 2026-12-30.

A backend (`QueueBackend`) stores job records and hands each due one to exactly one worker: `add` (with the key
check), `reserve`, `complete`, `release` (back with a later `runAt`), `fail`, `list`, `counts`, `nextRunAt`,
`retryFailed`, `flushFailed` and `close`. Finished jobs are deleted; failed ones stay, as the failed jobs table.

- **Leases instead of heartbeats.** `reserve` sets `lockedUntil = now + lease`, where the lease is the longest job
  timeout plus 30 seconds. A worker enforces the timeout itself, so only a crashed or killed worker lets a lease
  run out. The next `reserve` (any worker, any process) releases expired leases first: the job goes back to
  waiting, the lost run counted as an attempt, or fails with "the worker stopped before the job finished" when no
  attempt is left. Heartbeats would add a timer per job for the same guarantee.
- `complete`, `release` and `fail` act only while the caller still holds the lease, so a late answer from a worker
  whose lease was taken over changes nothing.
- **Memory** is the default outside production: a `Map`, gone on restart, private to the process.
- Delivery is at least once on every backend.
