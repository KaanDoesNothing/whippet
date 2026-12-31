# 0552: SQLite through `whippet-lang/db`, Postgres through `Bun.SQL`

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0550](0550-data-layer.md).

## Decision

A driver is four calls: `all(text, params)`, `exec(text)`, `transaction(fn)`, `close()`.

- **SQLite** wraps a `defineDatabase` database (`bun:sqlite`). Bun 1.5's `Bun.SQL` also speaks SQLite (and MySQL,
  MariaDB), but `bun:sqlite` is what `whippet-lang/db`, sessions (`sqliteStore`) and the accounts store already open;
  one connection per file avoids two handles fighting over locks. `bun:sqlite` has one connection, so a transaction
  (`BEGIN IMMEDIATE`) holds a gate: queries from outside wait until it ends instead of landing inside it (the
  behaviour `Bun.SQL`'s SQLite adapter documents and we avoid). Nested transactions are savepoints.
- **Postgres** uses `new SQL(url)` from `bun`, `sql.unsafe(text, params)` with `$n` placeholders, `sql.begin` and
  `tx.savepoint`. JSON parameters are sent as text with a `::jsonb` cast, uuid keys with `::uuid`.
- No new dependency: both are built into Bun.
- **Tests** always run on SQLite. `test/data/postgres.test.ts` runs against `WHIPPET_TEST_POSTGRES_URL` when it is set
  and is skipped with the reason in its name otherwise. The Postgres migrator's SQL is also exercised on SQLite
  (`test/data/migrator.test.ts`), which accepts `$1` placeholders.

## Not now

MySQL: `Bun.SQL` supports it, but DDL commits implicitly there (no transactional migrations) and quoting differs
(backticks). A third dialect is a contained change in `columns.ts`, `schema.ts` and `driver.ts`.
