# 0553: The query builder and parameterized raw SQL

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0550](0550-data-layer.md).

## Decision

- **Fragments.** Text and values meet only in a `Fragment`: the `sql` tagged template keeps each `${value}` as a
  parameter, expands an array to a parameter list, and inlines nested fragments. A dialect renders it with `?` or
  `$n`. There is no API that splices a string into SQL; `ident(name)` quotes a checked identifier.
- **Tables** (`db.users`): `find`, `where`, `orderBy`, `with`, `withTrashed`, `onlyTrashed`,
  `all({ where, orderBy, limit, offset })`, `first`, `count`, `paginate`, `insert`, `insertMany`, `update(id, patch)`, `delete(id)`, `on`.
  Queries are immutable chains with `all`, `first`, `count`, `exists`, `paginate`, `update`, `delete`,
  `forceDelete`, `restore`.
- **`where` objects:** value `=`, `null` `IS NULL`, array `IN` (empty: matches nothing), operator objects
  (`eq ne gt gte lt lte in notIn like null`). `undefined` throws: silently dropping it would widen `update`/`delete` to every
  row. Unknown columns throw before SQL is built.
- **Writes need a `where`** on a query, and refuse `orderBy`/`limit`/`offset`/`with`. "Every row" is spelled
  ``where(sql`1 = 1`)``.
- **Writes return rows** through `RETURNING *` (SQLite 3.35+ and Postgres), which also yields the ids model events
  need. Timestamps are set in JavaScript so both dialects agree. Rows with the same columns go in one `INSERT`.
- **`paginate(page, perPage = 20)`** returns the brief's `Page<T>`: `{ rows, total, page, pages }`, page clamped.
- **Eager loading** is explicit and batched: one `WHERE key IN (...)` query per relation for the whole result
  (chunks of 500 keys), soft-deleted related rows left out. One level deep for now.
- **Transactions** pass a `tx` data object; events wait for the outermost commit.
