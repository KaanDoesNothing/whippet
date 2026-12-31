# 0574: Workers, graceful shutdown and test helpers

**Status:** accepted, 2026-12-30.

- `startWorkers({ concurrency, queues, pollInterval })` runs `concurrency` async loops in the process (not threads:
  jobs are mostly I/O). An idle loop sleeps until the next delayed job is due, at most `pollInterval` (default
  1 s, for jobs queued by other processes), and wakes at once when `enqueue` runs in the same process.
- The app process runs 2 workers by default (`jobs: { workers: 2 }`) once the server listens, if the app uses jobs:
  the `jobs` option, one of `app/jobs`, `app/listeners` and `app/notifications`, or a built-in job (the email
  queue). Tests and the prerender pass of `whippet build` never listen, so no worker runs there.
- **Shutdown** (0304): `stopGracefully` waits for `settleJobs()` next to `settleTasks()` within
  `WHIPPET_SHUTDOWN_TIMEOUT`; workers lease nothing new and finish the jobs in progress. A job still running when
  the timeout passes is abandoned; its lease runs out and another worker runs it again.
- `processNext({ worker })` leases and runs one job. `runJobs()` (also exported from `whippet-lang/test`, 0442) runs
  every due job in order and answers `{ done, retried, failed }`, which is how a test checks what a request queued.
