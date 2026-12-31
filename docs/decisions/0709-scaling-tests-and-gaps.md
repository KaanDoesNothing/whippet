# 0709: Scaling: tests and open points

**Status:** accepted, 2026-12-31. Closes the work of 0700 to 0708.

## Tests

- `test/cli/workers.test.ts`: real Bun workers on one port (a crash restarts with backoff; a rolling restart under a
  stream of requests answers every one with 200 and lets a slow request finish; stopping closes the port; a worker
  that cannot start fails the group), and the supervisor's logic with fake processes (several workers, Windows and
  macOS behaviour, failed replacements, backoff growth, the start timeout, stopping during startup, the worker side of
  IPC). `test/cli/e2e.test.ts` runs `whippet start --workers 2` on a built project and checks that the workers stop
  when the supervisor is killed.
- `test/engine/locks.test.ts`: the lock and counter contract for memory, SQLite (two connections to one file, as two
  processes), a Redis double, and real Redis and Postgres when `WHIPPET_TEST_REDIS_URL` and
  `WHIPPET_TEST_POSTGRES_URL` are set; expiry, fencing, lost locks, `rateLimit` across two storages.
- `test/engine/scheduled-locks.test.ts`: two schedulers sharing SQLite run a scheduled time once; a run held in
  another process is skipped; fs storage runs without locks; only worker 0 runs the schedule with memory storage.
- `test/realtime/brokers.test.ts`: two hubs and two apps sharing a Redis double; model events across processes;
  malformed payloads; the option; real Redis and Postgres (a 10 KB message through the table, in order).
- `test/deploy/overload.test.ts`: the gate's queue, timeout, exemptions and stale places; readiness with a real
  server at capacity and while draining.

All of these ran on Windows, with Redis 7 and Postgres 17 in local containers for the real-server cases.

## Open points for review

1. Several workers need Linux; the Linux path (load balancing between workers) runs in CI only.
2. Windows' `SO_REUSEADDR` lets a program that also sets it bind beside a worker (0700).
3. `ProviderTools.failed` became asynchronous (0705), a breaking change for custom providers.
4. The upload pending cap can be exceeded by up to the number of processes under a burst (0705).
5. Readiness has no delay before stopping (0708).
6. No command starts a rolling restart on Windows; it is available from code only (0700).
7. The docs site build and its accessibility checks were not run with this change (shared resources).
