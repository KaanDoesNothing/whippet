# 0627: A blueprint write that breaks a unique index answers 409

**Status:** accepted, 2026-12-31. Closes item 3 of [0609](0609-blueprints-and-live-queries-gaps.md) for unique
indexes; amends [0605](0605-blueprint-errors.md).

## Decision

A create or update whose insert or update fails on a unique index answers `409 Conflict` with
`{ "status": 409, "error": "A row with the same unique value already exists." }`, instead of a logged `500`. It is
the client's conflict (a taken slug or email), not a server fault. The answer does not name the index or column:
the error a driver throws (`UNIQUE constraint failed: tags.name`) would describe the schema.

The handler recognises `SQLITE_CONSTRAINT_UNIQUE` and `SQLITE_CONSTRAINT_PRIMARYKEY` (`code` of `bun:sqlite`'s
`SQLiteError`) and SQLSTATE `23505` (Postgres through `Bun.SQL`, in `errno`, also accepted in `code`).

## Not decided

Foreign-key failures (SQLite `SQLITE_CONSTRAINT_FOREIGNKEY`, Postgres `23503`) still answer `500`: whether a missing
parent is a `409` or a `422` depends on whether the client named it, which the blueprint does not know.

## Tests

`test/blueprints/blueprints.test.ts` creates the same tag twice and expects `201`, then `409` without the column
name.
