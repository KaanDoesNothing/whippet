# 0708: Overload protection and readiness

**Status:** accepted, 2026-12-31. Item 6 of [0019](0019-scaling-and-observability.md). Changes 0303.

## Overload

`http: { maxConcurrent, queue, queueTimeout }`. At most `maxConcurrent` requests are handled at once; up to `queue`
more (default `maxConcurrent`) wait in order for at most `queueTimeout` (default 5 s); the rest get `503` with
`Retry-After` (the queue timeout in seconds, 1 to 30), `Cache-Control: no-store` and a short text. It is off unless
`maxConcurrent` is set: a useful number depends on the app and the machine, and a wrong default would refuse traffic
the server could handle.

- The gate is the **last `onRequest` hook** of the plugin, so health checks, files, scripts, prerendered pages and
  refusals answered earlier never wait for a place. The push stream (`<path>/events`, limited by
  `realtime.maxConnections`) and WebSocket upgrades are never limited: they stay open for minutes.
- A place is given back in Elysia's `onAfterResponse`. Elysia does not call it for a response returned from an
  `onRequest` hook (checked): the gate is last among the plugin's hooks, but an app's own later `onRequest` hook that
  answers would keep a place. Places held longer than a minute are freed when the gate is full, so such a leak only
  loosens the limit for a minute and never refuses everything.
- Counting is per process. Under `--workers`, each worker has its own `maxConcurrent`.

## Readiness

With `health: true`, besides `<path>/health` (unchanged), `<path>/health/live` answers 200 while the process runs,
and `<path>/health/ready` answers 200 `{ "status": "ready" }`, or 503 with `starting` (before the server's
`onStart`), `draining` (graceful shutdown began: `stopGracefully` marks the process, as does Elysia's `onStop`) or
`overloaded` (the gate is full or has a queue). Orchestrators restart a process whose liveness probe fails and stop
sending traffic to one whose readiness probe fails, so the two must differ: an overloaded process must not be
restarted.

Bun stops accepting new connections as soon as a graceful stop begins, so `draining` is seen only on connections that
were already open (keep-alive from a load balancer). A delay before stopping, so a load balancer notices readiness
first, is left for later.
