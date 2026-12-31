# 0755: `pool.maxAge`, not `maxLifetime`

**Status:** accepted, 2026-12-31; raised with the lead. Part of [0752](0752-postgres-pools.md).

The work item named the option `maxLifetime`, as `Bun.SQL` does. The conventions say "one word per meaning: `maxAge`
for how long something stays valid, `timeout` for how long one try may take" (docs/conventions.md, 0622). How long a
pooled connection stays in use is exactly a `maxAge`, so the option is `pool.maxAge` and is mapped to Bun's
`maxLifetime`. For the same reason Bun's `connectionTimeout` (how long one attempt to connect may take) is
`pool.timeout`. `idleTimeout` keeps Bun's name: it is neither a validity period nor one try, and `Bun.serve` uses the
same word for the same idea.

If the lead prefers Bun's names, renaming is two lines in `src/data/pool.ts` and the docs.
