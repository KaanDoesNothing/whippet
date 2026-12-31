# 0706: The real-time broker option

**Status:** accepted, 2026-12-31. Item 2 of [0019](0019-scaling-and-observability.md). Ships the broker designed in
[0425](0425-several-processes.md).

`realtime: { broker }` takes `"redis"` (`REDIS_URL`), `"postgres"` (`DATABASE_URL`), `{ url, channel? }` (the scheme
picks `redis://` or `rediss://`, `postgres://` or `postgresql://`), `"memory"`, or a broker object as before.
`redisBroker()` and `postgresBroker()` are exported from `whippet-lang/realtime`. A broker the option opened is closed
when the app stops; one passed in belongs to the caller.

`PushBroker` gains two optional members: `ready()` (the subscription is in place, so later messages arrive; used by
tests) and `close()`.

- **Every message once per process, in one order.** Redis delivers a channel's messages to every subscriber in the
  order the server received them; Postgres delivers notifications in commit order. The publisher hears its own
  message through its subscription, like every other process, so `publish()` and live-query model events (0607)
  reach every page on every process.
- **Event ids stay per process** (0425): each hub numbers what it delivered under its own epoch. Numbering in the
  broker (a Redis `INCR` before `PUBLISH`) would not give one order either: two publishers can increment in one
  order and publish in the other. A stream that reconnects to another process presents an unknown id and refreshes
  every component (0423): one extra render, never a stale page.
- **Lost messages.** Redis pub/sub and `NOTIFY` drop messages while a subscriber reconnects (Bun resubscribes by
  itself). Streams of that process miss an update until the next one or a reconnect; the guide says so.

## Testing several processes in one

The hub was one per process on `globalThis`. `createHub(broker)` makes another, and `withHub(hub, fn)` runs `fn`, and
everything it starts, against it through `AsyncLocalStorage`. A test can then play two processes: two apps, each
handled inside its own hub, share a Redis double, and a stream opened on one hears a `publish` made while the other
handles a request. Outside `withHub` nothing changes.
