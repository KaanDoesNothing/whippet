# 0406: `cached()`, coalescing and stale-while-revalidate

**Status:** accepted, 2026-12-30. Security-relevant.

`cached(fn, { name, maxAge, swr, staleMaxAge, key, varies, storage, bypass, shouldStore })` returns a function with
the same arguments and an `invalidate(...args)`. Entries live in the `cache` mount under `functions:<name>:<key>`;
`invalidate(name, key?)` from `whippet-lang/storage` removes one entry or every entry of the function.

- **Defaults** follow Nitro: `maxAge` 60 seconds, `swr: true` (serve the stale value at once and refresh in the
  background), no `staleMaxAge` limit. Durations use the shared parser (`"10m"`).
- **Coalescing:** one computation per key at a time in a process; callers that arrive meanwhile await it. A
  background refresh that fails is logged and the stale value stays.
- **Keys:** the `key` option; else, when the first argument is a `Request` or has one (`{ request }`, as server
  route handlers receive), the method, path, sorted query and the `varies` request headers, hashed; else a hash of
  the JSON of the arguments (an error asks for `key` when they are not JSON).
- **Visitors never mix.** With a default request key, a request that carries a cookie or an `Authorization` header
  is computed fresh and never stored, unless `varies` names `cookie` or `authorization` (the cache is then per
  visitor). A developer who passes `key` decides for themselves; the guide says so.
- **Values** are JSON, round-tripped on every path so a hit and a miss return the same shape, or a `Response` (0407).
  A storage that fails (Redis down) is logged and the value computed without caching: the cache must never take the
  site down.
- An anonymous function needs `name`, because its entries must be addressable for `invalidate`.
