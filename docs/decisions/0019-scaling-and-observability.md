# 0019: Scaling past one process, and observability

**Status:** accepted, 2026-12-31. The user asked what to add for scalability and performance and left the choice to
Claude ("do what's best"). Whippet is fast on one process; these are the pieces that make it safe on several
processes and machines, and visible in production.

1. **Workers:** `whippet start --workers N` (or `auto` for one per core) runs N processes sharing the port through
   Bun's `reusePort`, restarts a crashed worker, and does rolling, zero-downtime restarts on `SIGHUP`.
2. **Shared real-time broker:** a Redis pub/sub broker for push and live queries (designed in 0425, not shipped),
   plus a Postgres `LISTEN/NOTIFY` option, so an update reaches viewers on every process and machine.
3. **Cross-process locks:** a `lock(name, fn, { ttl })` primitive backed by the storage drivers (SQLite, Redis,
   Postgres advisory locks), used so scheduled tasks run once per schedule across processes, and by the email queue
   and flag refresh where they need it.
4. **Shared rate limits:** `rateLimit` and the accounts and upload limits count in the storage layer when it is
   shared (Redis, SQLite), with the in-memory counter kept for single-process apps.
5. **OpenTelemetry:** traces for requests, routing, loads, render, queries, jobs and outgoing fetches, with trace
   context propagated into jobs; metrics (request rate, latency histograms, job queue depth, cache hit ratio) and a
   Prometheus `/metrics` endpoint; export over OTLP/HTTP without heavy SDKs where Bun allows.
6. **Overload protection:** a concurrent-request limit with a short queue, answering 503 with `Retry-After` instead
   of falling over; health reports readiness separately from liveness.

Later, recorded here so they are not forgotten: streaming HTML and `103 Early Hints`, CDN surrogate keys with
purging, Postgres pooling and read replicas, N+1 query warnings in DevTools, and a `whippet bench <url>` load test.
