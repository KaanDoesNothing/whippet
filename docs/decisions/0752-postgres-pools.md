# 0752: Postgres connection pools

**Status:** accepted, 2026-12-31. Part of [0750](0750-data-performance.md). Checked against Bun 1.5.0's
`runtime/sql.mdx` (Connection Pooling, Timeouts).

## Decision

`defineData({ url, pool: { max, idleTimeout, maxAge, timeout } })` maps to `new SQL({ url, max, idleTimeout,
maxLifetime, connectionTimeout })`. The same settings apply to the primary and to each replica: every server gets a
pool of its own.

| Option        | Bun.SQL             | Default                                           |
| ------------- | ------------------- | ------------------------------------------------- |
| `max`         | `max`               | `min(10, max(2, floor(80 / workers)))`            |
| `idleTimeout` | `idleTimeout`       | `"1m"` (Bun: off); `false` keeps idle connections |
| `maxAge`      | `maxLifetime`       | `"30m"` (Bun: off); `false` keeps them forever    |
| `timeout`     | `connectionTimeout` | `"10s"` (Bun: 30 s)                               |

- **Durations** use the shared parser: seconds or `"30m"`-style strings (0622). Bad values stop startup with
  `whippet: defineData.pool.<option>: ...`.
- **Per worker.** Each process of `whippet start --workers` (0700) has its own pools. Postgres allows 100
  connections by default; the default keeps all workers' primary pools within 80, leaving room for migrations,
  `psql` and other clients. `workers` comes from `WHIPPET_WORKERS` (a number, or `auto` for the core count). With
  64 or more workers the floor of 2 goes past the budget, and the guide says to raise `max_connections` or put
  PgBouncer in front.
- **Sizing rule** (in the guide): `max × workers × app instances ≤ max_connections − reserved`, per server. A
  replica's pool counts against the replica's `max_connections`.
- **Why the new defaults.** Bun never closes idle connections by default, so a fleet of workers keeps its peak
  number of sessions forever. A one-minute idle timeout gives them back; replacing connections after 30 minutes
  spreads them over servers again after a failover or a DNS change and bounds per-session memory growth.
  `idleTimeout` and `maxLifetime` never interrupt a query, a transaction or a reserved connection (Bun docs).
- The storage driver `postgres` (0703) and the Postgres broker keep their own clients; their connections count too.
