---
title: Database
description: "defineDatabase over bun:sqlite: migrations in app/db/migrations, whippet db migrate, status and new, typed queries and transactions."
imports:
  Snippet: ../../../components/Snippet.whip
---

`whippet-lang/db` is a thin helper over `bun:sqlite`, which is built into Bun. `defineDatabase` describes the database; the first query opens it and, in development, applies the migrations in `app/db/migrations`. You write SQL; there is no ORM. For typed models and queries on top of it, see [Models](/guides/models). The `app` starter of create-whippet opens its database with it and binds its models with `defineData`:

::Snippet(file="create-whippet/templates/app/app/db.ts")

## How it works

- **Nothing happens on import.** The file opens on the first query, with WAL journaling, foreign keys on and a five-second busy timeout.
- **Migrations** are files named `0001-create-users.sql` or `0002-backfill.ts`, applied in order, each once, each in a transaction with its record in the `_whippet_migrations` table. A TypeScript migration exports `up(db)`, which receives the `bun:sqlite` database. A failing migration is rolled back and stops the run with its name.
- **Builds.** `whippet build` copies `app/db/migrations` into `dist/` as it is, and the built server (also the `--compile` executable) reads that copy, wherever it is started from. A TypeScript migration runs from the copy, so it may import `bun:sqlite` types but not the project's other files.
- **Queries** are four calls: `db.all<Row>(sql, ...params)`, `db.get<Row>(sql, ...params)` (or `null`), `db.run(sql, ...params)` (`{ changes, lastInsertRowid }`) and `db.transaction(fn)`, which commits when `fn` returns and rolls back when it throws. Parameters are positional (`?`) or one object of named ones (`$id`). `Row` is what you say it is: SQLite does not check it. `db.sqlite` is the `bun:sqlite` database for anything else, such as `sqliteSessionStore(db.sqlite)` for sessions.

## The CLI

```sh
bunx whippet db new add-tags     # app/db/migrations/0002-add-tags.sql (--ts for TypeScript)
bunx whippet db status           # every migration: applied, pending, changed or missing
bunx whippet db migrate          # applies the pending ones
bunx whippet db rollback         # runs the down part of the last one (--steps <n>)
bunx whippet db fresh            # drops every table and migrates again (--force in production)
bunx whippet db seed             # runs app/db/seed.ts (needs defineData, see Seeders and factories)
```

`whippet db` loads the default export of `app/db.ts` (or `app/db/index.ts`). `status` exits with 1 when an applied migration was edited or deleted since: change the database with a new migration instead.

## Options

| Option       | Type                              | Default               | Example              |
| ------------ | --------------------------------- | --------------------- | -------------------- |
| `path`       | `string`                          | (required)            | `"data/app.sqlite"`  |
| `migrations` | `string`                          | `"app/db/migrations"` | `"db/migrations"`    |
| `migrate`    | `"auto"`, `"always"`, `"manual"`  | `"auto"`              | `"manual"`           |
| `root`       | `string`                          | the project           | `import.meta.dir`    |

`"auto"` migrates on first use outside production; `"always"` also in production, which suits one server that owns its file; `"manual"` only through `whippet db migrate` or `db.migrate()`.

Paths are relative to the project: the folder of `whippet.config.ts` when the config imports the database, as the starter does, or the folder `whippet db` runs for, so `bun test` from a monorepo's root finds the same file and migrations as `whippet dev`. A database the config does not import falls back to the working directory; set `root` for it.

## Limits

- One SQLite file is for one server. Several servers need a database server.
- `rollback` needs a down part: a `-- whippet:down` line in a SQL file, after which the undo SQL follows, or a `down(db)` export in a TypeScript one. `whippet make:migration` writes both parts ([Migrations](/guides/migrations)).
