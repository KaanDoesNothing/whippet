# 0403: The SQLite driver

**Status:** accepted, 2026-12-30.

`sqliteDriver({ path, table? })` keeps values in one table (`key`, `value`, `expires_at`) of a `bun:sqlite` database:
a file path (folders are created), `":memory:"`, or an open `Database` that the app owns and closes itself. Prefix
queries use `substr(key, 1, n) = ?` rather than `LIKE`, so `%` and `_` in keys are not wildcards. Expired rows never
read and are deleted whenever keys are listed. The table name is checked like `sqliteStore`'s (letters, digits and
`_`), because it is written into SQL.
