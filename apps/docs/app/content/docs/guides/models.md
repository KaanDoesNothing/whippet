---
title: Models
description: "defineModel describes a table with t schemas: typed rows, relations, timestamps, soft deletes and indexes, the same schema forms use."
imports:
  Snippet: ../../../components/Snippet.whip
---

`whippet-lang/data` describes each table once, with `defineModel` and the `t` schemas that routes and forms already use. A model gives you typed rows, its relations, and the columns `whippet make:migration` creates. `defineData` binds the models to a SQLite or Postgres database, and `db.users` queries them (see [Queries](/guides/queries)). It builds on [`whippet-lang/db`](/guides/database): the same migrations folder and `whippet db` command.

::Snippet(file="framework/data-models.ts")

::Snippet(file="framework/data-db.ts")

## How it works

- **Columns are `t` schemas.** `t.Integer()`, `t.Number()`, `t.String()`, `t.Boolean()`, `t.Date()`, `t.UnionEnum([...])` (text with a `CHECK`), and `t.Object(...)` or `t.Array(...)` (JSON) each become one column. `t.String({ format: "uuid" })` is a uuid.
- **`t.Nullable(...)`** allows `NULL`. **`t.Optional(...)`** may be left out of an insert; its `default` becomes the column's SQL default, as in `t.Optional(t.Boolean({ default: false }))`.
- **Rows are typed.** `RowOf<typeof users>` is the row a query returns: dates are `Date`, booleans `boolean`, JSON parsed, on SQLite as on Postgres. `InsertOf<typeof users>` is what `insert` takes: the key, nullable and optional columns may be left out.
- **The key** is `id` unless `primaryKey` names another column. The database generates an integer key; Whippet generates a uuid key when an insert leaves it out.
- **Relations** name the other model's table. `hasMany("posts", "userId")` and `hasOne(...)` read the other table's column; `belongsTo("teams", "teamId")` reads this model's column and makes it a foreign key, with an index, in generated migrations. Relations load only when a query asks with `with(...)`: there is no lazy loading.
- **`timestamps: true`** adds `createdAt` and `updatedAt`, set by inserts and updates. **`softDeletes: true`** adds `deletedAt`: `delete()` sets it, and queries leave those rows out.
- **Names are used as written**, quoted: `userId` is the column `"userId"`. Names are letters, digits and underscores.
- **One schema for forms.** `users.pick("name", "bio")` is a `t.Object` of those columns, ready for `defineForm` or a route's `body`; `users.schema` has every declared column.

::Snippet(file="framework/data-form.ts")

## Options

| Option        | Type                            | Default  | Example                                  |
| ------------- | ------------------------------- | -------- | ---------------------------------------- |
| `columns`     | `Record<string, TSchema>`       | required | `{ id: t.Integer(), email: t.String() }` |
| `primaryKey`  | `string`                        | `"id"`   | `"code"`                                 |
| `timestamps`  | `boolean`                       | `false`  | `true`                                   |
| `softDeletes` | `boolean`                       | `false`  | `true`                                   |
| `indexes`     | `{ columns, unique?, name? }[]` | `[]`     | `[{ columns: ["email"], unique: true }]` |
| `relations`   | `Record<string, Relation>`      | `{}`     | `{ posts: hasMany("posts", "userId") }`  |
| `publish`     | `boolean`                       | `true`   | `false`                                  |

`belongsTo(target, column, { onDelete })` takes `"cascade"`, `"set null"`, `"restrict"` or `"no action"`. `publish: false` stops the `model:<name>` messages on the real-time hub.

`defineData` takes `models` and one database: `database` (a `defineDatabase` SQLite database, with its migration settings) or `url` (`postgres://...` through `Bun.SQL`, or `sqlite://<path>`). With a `url`, `migrations` and `root` set the migrations folder. On Postgres, `pool` sizes each process's connection pool and `replicas` (with `replicaLag`) sends reads to read replicas; see [Database performance](/guides/database-performance).

Relations are what N+1 warnings suggest: a query per row by a `hasMany` key, or `find(id)` per row through a `belongsTo`, is reported in development with the `with(...)` that loads the rows at once.

## Security

- Table and column names come only from the models; a key that is not a column throws before any SQL is sent.
- Values are always parameters, also in the raw SQL escape hatch (see [Queries](/guides/queries)).
- Model events publish ids to the real-time hub, never row data.

## Limits

- The models' names are the database's names: there is no snake_case mapping.
- `t.BigInt()` and unions of different types cannot be columns.
- Integer keys are 32-bit `INTEGER` on Postgres.
- MySQL is not supported yet, although `Bun.SQL` speaks it.
