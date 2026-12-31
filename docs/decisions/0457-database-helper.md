# 0457: `whippet-lang/db` and `whippet db`

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

`defineDatabase({ path, migrations = "app/db/migrations", migrate = "auto", root = cwd })` returns a frozen object;
nothing opens until the first query (define functions never start work, `docs/conventions.md`).

- On open: `bun:sqlite` with `strict: true`, `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`.
- Calls: `all<Row>`, `get<Row>` (`null` when there is no row), `run`, `transaction(fn)`, `migrate()`, `status()`,
  `close()`, and `sqlite` for everything else. `Row` is the caller's claim, as with `bun:sqlite`'s own generics. No ORM.
- **Migrations** are `NNNN-kebab-name.sql` or `.ts` (exporting `up(db)`), applied in order, each in a transaction with
  its row in `_whippet_migrations (id, checksum, applied_at)`. Bad names and duplicate numbers throw. A comment-only
  SQL file is a no-op. `status` reports `applied`, `pending`, `changed` (checksum differs) and `missing`.
- TypeScript migrations load with Bun's synchronous `require`, so migrating, and the first query that triggers it,
  stay synchronous.
- **When:** `auto` migrates on first use when `NODE_ENV` is not `production`; `always` also in production (one
  server owning its file, as in the `app` starter); `manual` only when asked.
- **CLI:** `whippet db migrate | status | new <name> [--ts] [--root <dir>]`, loading the default export of `app/db.ts`
  or `app/db/index.ts`. Output starts with `whippet db:`; exit 0, 1 for changed or missing migrations or a failed
  one, 2 for usage errors.

The `app` starter's `db.ts` now uses it, with its tables in `app/db/migrations/0001-create-users-and-notes.sql`.
