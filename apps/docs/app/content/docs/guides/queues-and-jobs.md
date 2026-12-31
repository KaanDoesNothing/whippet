---
title: Queues and jobs
description: "Background jobs with defineJob in app/jobs and enqueue(), retries with backoff, timeouts, idempotency keys, and memory, SQLite or Redis queues."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A job is work that should not hold up a request: send an email, resize an image, call a slow API. Define it once in `app/jobs` with `defineJob` from `whippet-lang/jobs`, queue it with `enqueue`, and a worker runs it, retrying with backoff when it fails.

::Snippet(file="framework/app/jobs/welcome-email.ts")

Queue it from a server route, an action, a listener or a task:

::Snippet(file="framework/app/api/welcome.ts")

## How it works

1. `enqueue(job, payload, options)` checks the payload against the job's `t` schema (and that it is plain JSON), stores a record in the queue and resolves with `{ id, created }`. Nothing runs yet.
2. A worker leases the next due job: highest `priority` first, then the oldest. A lease lasts the job's `timeout` plus 30 seconds.
3. The worker checks the payload again (the record may predate a deploy that changed the schema) and calls `run(payload, ctx)`. `ctx` has `id`, `name`, `attempt`, `maxAttempts`, `queue`, `signal`, `storage`, `config` and `log` (the app's logger with `job` and `jobId` on every record). See the [context reference](/reference/context).
4. When `run` resolves, the job is removed. When it throws or passes its `timeout`, the attempt fails: the job waits for its backoff and runs again, until `retries` are used up. Then it is kept as a failed job with its last error. Throw `JobFailure` to fail it for good at once, for problems another try cannot fix.
5. A worker that crashes leaves its lease behind. When the lease runs out, another worker takes the job again, and the lost run counts as an attempt.

The server runs two workers by default. They sleep while nothing is due and wake as soon as a job is queued in the same process. When the server stops, the workers finish the jobs in progress, within the same timeout as requests in flight (see [Deploying](/guides/deploying)), and lease nothing new.

### Queues

Where the queue lives is the `jobs.backend` option:

| Backend  | Default for          | Survives a restart | Shared by                                |
| -------- | -------------------- | ------------------ | ---------------------------------------- |
| `memory` | development, tests   | no                 | this process only                        |
| `sqlite` | production           | yes                | every process on one machine             |
| `redis`  | when you choose it   | yes                | every process on every machine           |

SQLite leases a job inside a `BEGIN IMMEDIATE` transaction, so two workers never take the same one. Redis uses plain commands: a worker owns a job when its `ZREM` removed it from a sorted set, which Redis answers with 1 for exactly one caller.

::Snippet(file="framework/config-jobs.ts")

### Workers in their own process

Set `workers: 0` and run `whippet jobs work` next to the server, as many times as you like. The same command shows and fixes the queue:

::Snippet(file="framework/jobs-cli.sh")

The commands need a queue the server shares (`sqlite` or `redis`); they refuse a memory queue, which lives inside the server.

### In tests

Under `bun test` the queue is in memory and no worker runs. `runJobs()` from `whippet-lang/test` runs every due job and tells you what happened; `setJobsClock` moves time for delays and backoff:

::Snippet(file="framework/jobs-test.ts")

The DevTools have a Jobs tab: counts, the waiting, running and failed jobs with their errors, buttons to retry or delete failed ones, and the [events](/guides/events) emitted lately.

### Email

`email: { queue: true }` makes `sendEmail` queue the built-in job `email:send` on the queue `email`, so emails get the same workers, retries and failed jobs as your own. See [Email](/guides/email).

## Options

`defineJob({ ... })`:

| Option    | Type                                         | Default                                   | Example                                       |
| --------- | -------------------------------------------- | ----------------------------------------- | --------------------------------------------- |
| `name`    | string, letters, digits and `:._-`           | required                                  | `"emails:welcome"`                            |
| `schema`  | `t` schema                                   | none                                      | `t.Object({ userId: t.Number() })`            |
| `retries` | 0 to 100                                     | `3`                                       | `5`                                           |
| `backoff` | duration, or `{ type, delay, max, factor }`  | `{ type: "exponential", delay: "5s", max: "1h" }` | `"30s"` (fixed), `{ delay: "10s", factor: 4 }` |
| `timeout` | duration                                     | `"60s"`                                   | `"5m"`                                        |
| `queue`   | string                                       | `"default"`                               | `"mail"`                                      |
| `run`     | `(payload, ctx) => unknown`                  | required                                  |                                               |

`enqueue(job, payload, { ... })`:

| Option     | Type            | Default         | Example                |
| ---------- | --------------- | --------------- | ---------------------- |
| `delay`    | duration        | `0`             | `"10m"`                |
| `priority` | -100 to 100     | `0`             | `10`                   |
| `queue`    | string          | the job's queue | `"slow"`               |
| `key`      | 1 to 200 chars  | none            | `` `welcome:${id}` ``  |

`jobs` in `whippet.config.ts` (`true` for the defaults, `false` for no workers in the server):

| Option         | Type                                       | Default                                     |
| -------------- | ------------------------------------------ | ------------------------------------------- |
| `backend`      | `"memory"`, `"sqlite"`, `"redis"`, or a backend | `"sqlite"` in production, else `"memory"` |
| `path`         | SQLite file, relative to the project       | `"data/whippet.sqlite"`                     |
| `url`          | Redis URL                                  | `REDIS_URL`                                 |
| `workers`      | 0 to 64                                    | `2`                                         |
| `queues`       | list of queue names                        | every queue a job names                     |
| `pollInterval` | duration                                   | `"1s"`                                      |

## Security

- Payloads are stored as JSON in the queue. Put ids in them, not passwords or tokens, and load the record in `run`.
- A payload is checked against its schema when it is queued and again before it runs.
- `whippet jobs` and the DevTools buttons change the queue; the DevTools exist only under `whippet dev`.

## Limits

- `enqueue` runs one piece of work later. To let several listeners react to something use [`emit`](/guides/events), to tell a person use [`notify`](/guides/notifications), and to refresh open pages use [`publish`](/guides/real-time).
- Delivery is at least once: a worker that stops after the work but before removing the job runs it again later. Make jobs safe to repeat, or check in `run` whether the work was done.
- An idempotency key holds while its job is waiting, running or failed; once the job finished, the same key queues a new job.
- A job that ignores `ctx.signal` keeps running after its timeout; only its result is ignored.
- A job is not tied to the request that queued it: it runs to its end even when that visitor left before the page finished ([cancellation](/guides/streaming#cancellation)). Its `ctx.signal` is the job's own.
- The SQLite queue is for one machine. Use Redis when workers run on several.
