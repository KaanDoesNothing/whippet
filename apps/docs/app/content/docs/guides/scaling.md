---
title: Scaling
description: "whippet start --workers, a shared real-time broker over Redis or Postgres, lock() across processes, shared rate limits, overload protection and readiness checks."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

One Whippet process is fast, but a site outgrows it: more cores than one process uses, several machines behind a load balancer, deploys that must not drop requests. Scaling is mostly configuration: run several workers, give them a shared storage and a shared real-time broker, and the framework makes scheduled tasks, rate limits and live updates behave as if there were one process.

::Snippet(file="framework/config-scaling.ts")

Then start one worker per core:

::Snippet(file="framework/workers.sh")

::Callout(title="An experiment" tone="warning")
  Whippet is not ready for production and is not published. This page describes how the pieces behave so you can try them; it is not advice to run Whippet on a real site.

## How it works

### Workers

`whippet start --workers <n|auto>` starts a supervisor that runs the built server N times (`auto` is one per CPU core). The workers share the port, and Linux spreads connections between them. `WHIPPET_WORKERS=<n|auto>` does the same for `bun dist/server.js`, and the executable of `whippet build --compile` takes `--workers` too.

- A worker that crashes is started again after half a second, doubling up to 30 seconds while it keeps crashing.
- `SIGHUP` replaces the workers one at a time: a new worker listens before the old one stops, so a deploy refuses no connection. Run `whippet build`, then send `SIGHUP`.
- `SIGTERM` or `SIGINT` stops every worker [gracefully](/guides/deploying#stopping-gracefully).
- Each worker knows its number from `WHIPPET_WORKER_ID` (from 0) and the count from `WHIPPET_WORKERS`.

Sharing a port needs `SO_REUSEPORT`, which Bun supports only on Linux. On Windows and macOS one worker runs, still restarted when it crashes, and `whippet start` says so.

### Shared storage

Workers are separate processes: memory is not shared. Point [storage](/guides/storage) at SQLite (one machine), Redis or Postgres (several machines), and these features work across all of them:

- **Locks.** `lock(name, fn)` runs `fn` in one process at a time.
- **Scheduled tasks.** Each scheduled time runs once, in whichever process takes its lock first; see [scheduled tasks](/guides/scheduled-tasks).
- **Rate limits.** `rateLimit`, the [accounts](/guides/accounts) limits and the upload cap count together.

With memory storage, only worker 0 runs the schedule, so a task still runs once per time, and rate limits count per worker.

A site that already has Postgres needs no Redis: the storage, its locks (Postgres advisory locks) and the broker can all use it.

::Snippet(file="framework/config-scaling-postgres.ts")

### Locks

::Snippet(file="framework/lock-usage.ts")

`lock` resolves `{ acquired: true, value }`, or `{ acquired: false }` when another process held the lock for longer than `wait`. While `fn` runs, the lock is renewed; if the process dies, the lock frees itself after `ttl`. `fn` receives `fence`, a number that grows each time the lock is taken, and `signal`, aborted if the lock was lost. Store `fence` with what you write and refuse a write with a smaller one, and a process that was paused past its `ttl` cannot overwrite the next holder's work.

Locks live in the storage driver that holds `locks:<name>`. Mount one at `locks` to keep them apart from other data.

### Real-time broker

`publish()` and [live queries](/guides/live-queries) tell the pages that listen to a topic. Without a broker they reach only the pages connected to the process that published. `realtime: { broker: "redis" }` (or `"postgres"`) carries every message to every process, so a change made on one worker refreshes pages open on all of them. See [real-time](/guides/real-time#several-processes).

### Overload and readiness

With `http.maxConcurrent`, each process handles at most that many requests at once. Up to `queue` more wait for a place for at most `queueTimeout`; the rest are answered at once with `503 Service Unavailable` and `Retry-After`. A server that says no quickly keeps its latency for the requests it accepts, instead of slowing every request down until it runs out of memory. Health checks, static files, the push stream and WebSockets are never limited.

With `health: true`, two more endpoints tell an orchestrator how a process is doing:

::Snippet(file="framework/health-ready.txt")

`/live` fails only when the process is gone: restart it. `/ready` fails while the server starts, while it is draining after `SIGTERM`, and while it is at capacity: send traffic elsewhere for now, but do not restart it.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `whippet start --workers <n>` | one process | Runs N workers behind a supervisor; `auto` is one per core. `WHIPPET_WORKERS` does the same. |
| `storage: { "": { driver: "redis" } }` | memory | Shared storage for locks, rate limits and scheduled runs. Also `"sqlite"` and `"postgres"`. |
| `realtime.broker` | this process only | `"redis"` (`REDIS_URL`), `"postgres"` (`DATABASE_URL`), `{ url, channel }` or a broker object. |
| `http.maxConcurrent` | off | Requests each process handles at once. |
| `http.queue` | `maxConcurrent` | Requests that may wait for a place; `0` refuses at once. |
| `http.queueTimeout` | `"5s"` | How long a request waits before it gets `503`. |
| `health: true` | off | `/_whippet/health`, `/_whippet/health/live` and `/_whippet/health/ready`. |
| `lock(name, fn, { ttl, wait })` | `ttl: "30s"`, `wait: 0` | `ttl` frees the lock of a process that died; `wait` waits for a held lock. |
| `rateLimit({ name })` | window and `max` | Names the counts in shared storage; limits on one route with the same settings share counts unless named. |

## Security

- Every worker and machine needs the same `WHIPPET_SECRET`, or a page rendered by one worker is refused by the next.
- Give Redis and Postgres a password and keep them off the public internet: storage holds sessions when you put them there, rate-limit counts and locks, and the broker carries every `publish()` detail.
- Rate limits keyed on the client address need the address your proxy forwards; see [deploying](/guides/deploying#before-you-go-live).

## Limits

- Several workers need Linux. On Windows a rolling restart is only available from code, since Windows has no `SIGHUP`.
- On Windows, a program that also allows port sharing could listen on the same port beside a worker.
- `maxConcurrent` counts per process: four workers with `maxConcurrent: 200` handle up to 800 requests at once.
- `/ready` reports `draining` only on connections that were already open, because a stopping server accepts no new ones.
- A lock with a `ttl` can be held twice for a moment if a holder pauses longer than its `ttl`; use `fence` where that matters. Postgres locks have no `ttl`: they end with the holder's connection.
- The broker drops messages while a process reconnects to Redis or Postgres; pages on that process catch up at the next change or reconnect.
- The upload cap can be passed by up to one upload per process when the same visitor uploads to several processes at the same instant.
