# 0550: `whippet-lang/data`, a thin typed data layer on `whippet-lang/db`

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Item 1 of [0017](0017-full-stack-framework.md).

## Decision

A new entry point, `whippet-lang/data`, adds models and a query builder on top of `whippet-lang/db`
([0457](0457-database-helper.md)) instead of beside it:

- `defineModel(name, { columns, primaryKey, timestamps, softDeletes, indexes, relations, publish })` describes a
  table with `t` schemas ([0551](0551-models-from-t-schemas.md)).
- `defineData({ models, database | url })` binds models to a database and returns `db`: a table per model
  (`db.users`) next to `sql`, `query`, `table`, `transaction`, `migrate`, `rollback`, `status`, `fresh`, `close`.
  Model keys that would hide a call throw. Nothing connects until the first query (define functions never start
  work).
- `database` is a `defineDatabase` SQLite database, so its file, pragmas, migrations folder and `migrate` mode apply
  unchanged. `url` is `postgres://` (through `Bun.SQL`) or `sqlite://<path>`.
- The `whippet db` command and `app/db.ts` stay the entry: `app/db.ts` may now export either object by default.

## Why

- **Asynchronous everywhere.** `bun:sqlite` is synchronous and `Bun.SQL` is not. One promise-based interface lets
  code written against SQLite in development run on Postgres in production. The cost is an `await` on SQLite calls
  that could be synchronous; `whippet-lang/db` keeps its synchronous calls for code that wants them.
- **Thin, explicit, typed.** Inspired by Drizzle (schema as code, SQL-shaped calls), Eloquent (relations, soft
  deletes, timestamps, factories) and Waterline (one model API across adapters), without active records, lazy
  loading or global connections. A row is a plain object; a relation loads only when `with(...)` asks.
- **One schema system.** Columns are the same `t` schemas forms and routes use ([0557](0557-forms-reuse-model-schemas.md)).

## Records

0551 models, 0552 drivers, 0553 query builder and raw SQL, 0554 migrations from models, 0555 model events,
0556 factories, seeders and `testData`, 0557 forms, 0558 examples, 0559 tests and gaps.
