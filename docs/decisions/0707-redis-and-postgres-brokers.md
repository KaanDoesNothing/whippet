# 0707: How the Redis and Postgres brokers work

**Status:** accepted, 2026-12-31. Part of [0706](0706-shared-real-time-broker.md). No new dependency.

## Redis

Two `Bun.RedisClient` connections, opened on first use: one publishes `{"topic","detail"}` as JSON on the channel
(`whippet:push` by default), the other subscribes, since a subscribed connection cannot send other commands.
Payloads that are not JSON objects with a valid topic are dropped, because a channel may be shared. Bun marks its
pub/sub as experimental; it is the only Redis client that needs no package.

## Postgres

`Bun.SQL`'s `listen()` (one dedicated connection, subscribed again with backoff after a drop) and `notify()`. The
channel (`whippet_push`) must be letters, digits and `_`.

Postgres refuses `NOTIFY` payloads of 8000 bytes or more, and a detail may be 16 KiB (0421). A message of 7900 bytes
or more is inserted into `<channel>_messages` (`id BIGSERIAL, message TEXT, created_at`) and only `{"$ref":<id>}` is
notified; receivers read the row. Rows older than a minute are deleted on each such insert. Notifications are handled
one after another through a promise chain, so a message read back from the table keeps its place before the small
messages that follow it.
