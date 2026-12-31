# 0570: `whippet-lang/jobs`: `defineJob` and `enqueue`

**Status:** accepted, 2026-12-30. Implements item 4 of [0017](0017-full-stack-framework.md). Ideas from Laravel
queues (jobs with tries, backoff and timeout, a failed jobs table) and BullMQ (job ids for deduplication,
priorities, delays); the shape follows `docs/conventions.md`.

- `defineJob({ name, schema, retries, backoff, timeout, queue, run })` in `app/jobs/**.ts`, default-exported. It
  returns a frozen `Job` with its settings resolved to numbers and registers it by name in the process's jobs state
  (on `globalThis`, like the hub, 0421), so a worker that leases a record finds the code. `name` is required rather
  than taken from the file path, because records outlive files: renaming a file must not orphan queued jobs.
- `retries` counts runs after the first (default 3, so four runs), as the brief says; Laravel's `tries` and
  BullMQ's `attempts` count all runs, which reads oddly next to the word "retry".
- `backoff` is a duration (fixed) or `{ type: "exponential" | "fixed", delay, max, factor }`; the default is
  exponential from 5 s, doubling, capped at one hour. No jitter, so tests with a fake clock are exact.
- `timeout` (default 60 s) fails the attempt and aborts `ctx.signal`; a job that ignores the signal keeps running
  but its result is ignored.
- `throw new JobFailure(message)` fails a job for good without retries (BullMQ's `UnrecoverableError`).

## The verb: `enqueue`, not `dispatch`

`dispatch` already sends DOM events from `@server` actions (conventions.md), and Laravel's `dispatch(job)` would
make one word mean two things on one page of code. `enqueue(job, payload, { delay, priority, queue, key })` is a
plain verb that says what happens: the job is stored and runs later. `dispatchJob` was rejected as a compound of
the same overloaded word.

- The payload is checked against the schema (a `TypeError` naming the job and the path) and must be plain JSON
  (`assertJson`), because it is stored.
- `priority` is -100 to 100, higher first (BullMQ uses lower-is-first; "higher runs first" reads naturally).
- `key` is an idempotency key: while a job with that key is waiting, running or failed, `enqueue` adds nothing and
  answers `{ id, created: false }`. A finished job frees its key; keeping keys forever would need a store with
  expiry.
- `setJobsClock(fn)` replaces the queue's clock for tests of delays and backoff.
