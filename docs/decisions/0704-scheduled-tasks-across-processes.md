# 0704: Scheduled tasks run once across processes

**Status:** accepted, 2026-12-31. Item 3 of [0019](0019-scaling-and-observability.md). Changes 0417 ("nothing is
locked across processes").

Every process still runs the scheduler's timers; locks in the app's storage decide who runs each time:

1. **A lock per run**, `tasks:<name>:run:<scheduled ISO time>`, with a 10-minute ttl, **not released** after the run.
   A process whose clock is a few seconds late finds it held and does nothing, instead of running the same time
   again after the first process finished. Ten minutes is far more than clocks of two servers differ; per-run names
   never collide with the next run.
2. **A lock per task while it runs**, `tasks:<name>:running` (60 s ttl, renewed), released after the run. A run still
   going in another process makes this process skip the next time with
   `whippet: task <name> is still running in another process; skipped the run of <time>.`

The in-process "already running" check of 0417 stays and comes first. A storage that cannot lock (fs at `locks`)
runs the schedule without locks, as before, with one warning. With memory storage under `whippet start --workers`,
only worker 0 runs the schedule (locks in memory are per process), so the default setup never runs a task once per
worker. A server that begins to stop while it takes the locks gives them back and leaves the run to the others.

## Other single-runner work

- **Email and notifications** go through the job queue (0579), whose leases already hand each job to one worker
  across processes (0571). No lock is added.
- **Flag refresh** (0548) only reads overrides from storage every few seconds; every process must read them, so it
  needs no lock.
