# 0573: The Redis queue

**Status:** accepted, 2026-12-30. No new dependency: Bun's `RedisClient`, as the storage driver uses (0404).

Keys under `<base>:jobs:`: `job:<id>` (the record as JSON), `delayed:<queue>` (sorted by `runAt`), `ready:<queue>`
(due jobs, sorted by priority then `runAt`), `running` (sorted by lease end), `failed` (sorted by failure time),
`key:<key>` (idempotency keys, `SET NX`) and `queues`.

No Lua. A worker moves due delayed jobs to their ready set, looks at the head of each queue it serves, and claims
the best with `ZREM`: Redis answers 1 to exactly one caller, so two workers never lease the same job. Expired
leases are claimed the same way from `running`. A Lua script (`EVAL`) would do it in one round trip, but a test
double would then have to run Lua; plain commands keep the double small and every step testable. The cost is a
few round trips per lease.

Tested against a double (`test/jobs/fake-redis.ts`), and against a real server only when `WHIPPET_TEST_REDIS_URL`
is set.
