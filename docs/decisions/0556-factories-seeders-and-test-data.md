# 0556: Factories, a built-in fake data helper, seeders and `testData`

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0550](0550-data-layer.md).

## Decision

- **`defineFactory(model, (fake, index) => values, { seed })`** returns `make`, `makeMany`, `create(db)`,
  `createMany(db, n)` with overrides. It takes the model object rather than the table name the brief sketched
  (`defineFactory("users", ...)`): the model carries the insert type, so a factory that forgets a required column
  does not compile. `create` inserts through `db.table(model)`, so events and timestamps behave as for any insert.
- **The fake helper is built in**, not `@faker-js/faker`: a 32-bit seeded generator (mulberry32) with a few lists
  gives names, unique emails under `example.com` (reserved for examples), words, sentences, numbers, dates and
  uuids. Seeded means reproducible test data. No dependency, so no record for one; a project can still use faker in
  its own factories.
- **Seeders:** `whippet db seed` runs the default export of `app/db/seed.ts`, declared with `defineSeeder(fn)`,
  passing the `defineData` object.
- **Tests:** `testData(models)` in `whippet-lang/test` returns a data object over a new in-memory SQLite database
  with tables created straight from the models (`createTablesSql`), skipping migrations: fast, isolated, and the
  same DDL `make:migration` would write.
