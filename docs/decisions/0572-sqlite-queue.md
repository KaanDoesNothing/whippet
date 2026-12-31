# 0572: The SQLite queue

**Status:** accepted, 2026-12-30. No new dependency (`bun:sqlite`).

The default backend in production: one table `whippet_jobs` in `data/whippet.sqlite` (the `jobs.path` option),
created with `CREATE TABLE IF NOT EXISTS`, in WAL mode with a 5 s busy timeout. `reserve` runs in
`db.transaction(...).immediate()`: `BEGIN IMMEDIATE` takes the write lock before the `SELECT`, so a second worker,
in this process or another on the same machine, waits and then sees the lease. Idempotency keys are a `UNIQUE`
column, checked in the same immediate transaction as the insert.

Tested with four workers over two connections to one file (no job leased twice), and with two worker groups, one
through `startWorkers` and one through a second connection, as another process would.

The data layer (0550s) had no models yet; the table belongs to the queue, not to the app's models, so it stays
outside the app's migrations even once they exist.
