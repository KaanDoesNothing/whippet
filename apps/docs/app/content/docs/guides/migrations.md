---
title: Migrations
description: "whippet make:migration writes reviewable SQL from model changes; whippet db migrate, rollback, status and fresh run it."
imports:
  Snippet: ../../../components/Snippet.whip
---

Change a model, then run `whippet make:migration`: it compares the models with the snapshot saved next to the migrations and writes the SQL that changes the tables, with a way back. You read it, then apply it with `whippet db migrate`. The files are the ones [`whippet-lang/db`](/guides/database) already runs, so hand-written migrations sit next to generated ones.

::Snippet(file="framework/data-migration.sql")

## How it works

- **The snapshot.** `app/db/migrations/.snapshot.json` holds the tables as of the last generated migration; commit it with the migration. `make:migration` compares the models with it, writes `NNNN-<name>.sql`, and saves the new snapshot.
- **What it writes.** New tables (each after the tables it points at), dropped tables, added, dropped and changed columns, indexes, and foreign keys from `belongsTo`. Each file has the up part, then a `-- whippet:down` line and the way back.
- **Review notes.** Lines starting with `-- review:` mark what needs a look: a `NOT NULL` column without a default (rows already in the table need a value), a dropped table, or a column dropped while another is added (for a rename, write `RENAME COLUMN` instead).
- **SQLite** changes a table in place only by adding columns. For anything else the migration rebuilds the table: a new table, the rows copied, the old table dropped and the new one renamed. Such a file starts with `-- whippet:rebuild`; the runner turns foreign key enforcement off around it, so dropping the old table cascades nothing, and checks every foreign key before it commits.
- **Postgres** gets an `ALTER TABLE` per change. A migrations folder is for one database: the snapshot says which.
- **Running.** Each migration runs once, in a transaction, recorded in `_whippet_migrations` with a checksum. `rollback` runs the down parts of the last ones, newest first. A TypeScript migration undoes itself with a `down(db)` export.

```sh
bunx whippet make:migration            # named from the changes, such as 0002-add-column-users-bio.sql
bunx whippet make:migration add tags   # 0003-add-tags.sql
bunx whippet db migrate                # applies the pending migrations
bunx whippet db rollback               # undoes the last one (--steps 3 for more)
bunx whippet db status                 # applied, pending, changed or missing
bunx whippet db fresh                  # drops every table and migrates again
```

## Options

| Command                         | Option         | Effect                                       |
| ------------------------------- | -------------- | -------------------------------------------- |
| `whippet make:migration [name]` | `--root <dir>` | the project folder                           |
| `whippet db rollback`           | `--steps <n>`  | how many migrations to undo, default 1       |
| `whippet db fresh`              | `--force`      | allows it when `NODE_ENV` is `production`    |
| `whippet db new <name>`         | `--ts`         | an empty TypeScript migration instead of SQL |

`make:migration` needs `app/db.ts` to export `defineData({ ... })` by default; `whippet db` works with that or with a plain `defineDatabase`.

## Security

- `fresh` deletes every row. It refuses to run in production unless you add `--force`.
- An applied migration that was edited shows as `changed` in `status`, which exits with 1: change the database with a new migration instead.

## Limits

- A rename looks like a drop and an add; edit the file to `RENAME COLUMN` or `RENAME TO`.
- A rebuilt SQLite table loses the triggers and views that name it; recreate them in the same migration.
- `fresh` on Postgres drops the tables of the current schema only.
