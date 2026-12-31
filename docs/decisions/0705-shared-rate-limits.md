# 0705: Rate limits count in shared storage

**Status:** accepted, 2026-12-31. Item 4 of [0019](0019-scaling-and-observability.md). Changes 0104, 0482 and the
accounts limits of 0568.

`windowCounter(name, window)` (internal, `src/storage/counter.ts`) counts fixed windows under
`ratelimit:<name>:<sha256 of the key>`. When the driver that holds that key is `shared` and has `increment` (SQLite,
Redis, Postgres), it counts there in one atomic step; otherwise (memory, fs, a custom driver) it counts in the
process exactly as before. The storage is read on every count, so a limit created at import time follows the app's
config. When the shared storage fails, the count falls back to the process and a warning is logged at most once a
minute: a rate limit must not take the site down with its storage, as for `cached()` (0406).

- **`rateLimit` from `whippet-lang/auth`** keeps its API and gains `name`. Counts are per Elysia route (`ctx.route`)
  and per `name`, which defaults to the window and `max`: two limits with equal settings on one route share counts
  unless named. In memory each `rateLimit()` keeps its own counts, as before.
- **Accounts** limits (per client, per address, and failed code attempts) count the same way under
  `ratelimit:accounts:`. **API change:** `ProviderTools.failed(key, max)` now returns `Promise<boolean>`, because a
  shared count is asynchronous. A custom provider that calls it without `await` gets a type error (a `Promise` in a
  condition), not a silent pass.
- **Upload pending cap** (`uploads.maxPending`): with shared storage, each pending upload is a key under
  `uploads:pending:<owner>:` that expires with its token, and `uploads:held:<upload>` names the owner for `release`.
  Counting is a listing, so uploads of one owner arriving at the same instant on several processes may pass the last
  place together: the cap can be exceeded by at most the number of processes.

Windows stay fixed (they start at the first count); a sliding window would need a sorted set per key.
