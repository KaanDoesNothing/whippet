# 0559: Data layer tests and gaps

**Status:** open, 2026-12-30. Part of [0550](0550-data-layer.md). Gaps raised, not decided.

## Tests

`packages/whippet/test/data/`: `query.test.ts` (reads, operators, writes, soft deletes, uuid keys, relations, raw
SQL, transactions, events and the hub), `models.test.ts` (models, columns, fragments, `defineData` checks, forms,
factories, fake data, `testData`, event chunking), `migrations.test.ts` (`make:migration` and `whippet db` end to end
in temporary projects: create, add a column, a SQLite rebuild that keeps rows and fires no cascade, rollback,
status, fresh, seed; Postgres DDL), `migrator.test.ts` (the Postgres runner over SQLite) and `postgres.test.ts`
(skipped without `WHIPPET_TEST_POSTGRES_URL`).

## Gaps

1. **The Postgres driver is not covered locally.** Its 25 lines run only with `WHIPPET_TEST_POSTGRES_URL`; CI
   should start a Postgres service and set it.
2. **`--root` and `app/db.ts` paths.** `defineDatabase` resolves its paths against the working directory unless the
   file passes `root`, so `whippet make:migration --root x` (like `whippet db --root x`) reads the project's `db.ts`
   but writes where that file says. Passing `root: import.meta.dir + "/.."` in templates, or the CLI changing
   directory, would settle it.
3. **Nested eager loading** (`with("posts.comments")`) and **joins** in the builder.
4. **Column naming:** names are used as written; a `columnNames: "snake"` option for existing Postgres schemas.
5. **MySQL** through `Bun.SQL` (implicit DDL commits make migrations non-transactional).
6. **Live queries** (item 5 of 0017) can now subscribe to `model:<name>`; the `@server` line is not built yet.
7. **`t.Date()` accepts strings** in Elysia while the row type is `Date`; inserts convert strings, but `InsertOf`
   asks for a `Date`. Widening insert types for dates is open.
8. **Blueprints** (item 3 of 0017) can build on `db.table(model)`, `paginate` and `model.pick` for bodies.
