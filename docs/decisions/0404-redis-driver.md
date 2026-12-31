# 0404: The Redis driver uses Bun's built-in client

**Status:** accepted, 2026-12-30. No new dependency.

Bun 1.5 ships `Bun.RedisClient` (checked: `typeof Bun.RedisClient === "function"`), so the Redis driver needs no
package. It only calls `send(command, args)`, typed as the small `RedisLike` interface, so a test double or another
client can stand in. Keys are `<base>:<key>` (`base` defaults to `whippet`); expiry is `SET ... PXAT`; listing uses
`SCAN ... MATCH` with the glob characters of the prefix escaped, never `KEYS`, so it does not block the server;
clearing deletes in batches of 500. The URL defaults to `REDIS_URL`, then Bun's default.

Tests run the shared driver contract against a double of these commands. When `WHIPPET_TEST_REDIS_URL` names a
server they also run against it; otherwise that case is reported as skipped, with the reason in its name.
