---
title: Queries
description: "db.users.where(...).first(), find, all, paginate, insert, update, delete, with(...) without N+1, transactions, model events and raw SQL that is always parameterized."
imports:
  Snippet: ../../../components/Snippet.whip
---

Every model of `defineData` is a table on `db`: `db.users`. Queries are short chains that compile to one parameterized statement each and return promises of typed rows, on SQLite and Postgres alike. Relations load only when you ask, with one query per relation for the whole result.

::Snippet(file="framework/data-queries.ts")

## How it works

- **Reading.** `find(id)`, `first()`, `all()`, `count()`, `exists()` and `paginate(page, perPage)` run the query. `where`, `orderBy`, `limit`, `offset`, `with`, `withTrashed` and `onlyTrashed` return a new query, so a query can be kept and extended.
- **Conditions.** In `where({...})` a value means `=`, `null` means `IS NULL`, an array means `IN`, and an object holds comparisons: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `notIn`, `like` and `null`. Keys and `where` calls are joined with `AND`. For anything else, such as `OR` or a function, pass a `sql` fragment.
- **Paging.** `paginate(page, perPage = 20)` returns `{ rows, total, page, pages }`, the shape the admin example's tables use. `page` is clamped to the pages there are, so a page number from a link is safe to pass.
- **Relations.** `with("posts", "team")` adds `posts` (an array) and `team` (a row or `null`) to each row, typed. Each relation is one `SELECT ... WHERE "userId" IN (...)` for every row of the result. In development, a request that queries once per row instead gets a warning naming the `with(...)` to use, and `expectNoNPlusOne` fails such a test (see [Database performance](/guides/database-performance)).
- **Writing.** `insert(values)` and `insertMany([...])` return the rows as stored, with keys, defaults and timestamps. `update(id, patch)` returns the row or `null`; `delete(id)` returns whether there was one. On a query, `update(patch)`, `delete()`, `forceDelete()` and `restore()` change every matching row and return them. On a soft-deleting model `delete` sets `deletedAt`, and `forceDelete` removes the row.
- **Transactions.** `db.transaction(async (tx) => ...)` commits when the function resolves and rolls back when it throws. Use `tx.users` inside, not `db.users`. Nested calls are savepoints. On SQLite, queries from outside wait until the transaction ends. With [read replicas](/guides/database-performance#read-replicas), a transaction runs on the primary, reads included.
- **Replicas and `db.primary`.** With `replicas`, reads go to the replicas and writes to the primary; after a write, the rest of the request reads from the primary. `db.primary.users` always reads from the primary.
- **Cancelling.** `db.withSignal(ctx.signal)` is `db` with every query, raw SQL and transactions included, tied to a signal: once it aborts, the next statement rejects with its reason, and on Postgres a running statement is cancelled on the server. SQLite cannot interrupt a statement that started, so it checks before each one. Pass the request's signal to slow reads so they stop when the visitor leaves ([cancellation](/guides/streaming#cancellation)); a write that must not stop halfway belongs in a transaction, which rolls back when a statement is cancelled.
- **Raw SQL.** `` db.sql`SELECT ... WHERE id = ${id}` `` and `db.query(fragment)` return the rows as the database sends them. Every `${value}` is a parameter, an array becomes a list of parameters, and a nested `sql` fragment is inserted as SQL. `ident(name)` quotes a name chosen at run time after checking it.
- **Model events.** `db.users.on("created" | "updated" | "deleted", fn)` runs after the write commits (after the transaction, for writes inside one), with the ids and rows, and returns a function that removes the listener. Each write also emits `model:users.created` (and so on) through `whippet-lang/events` and publishes `{ event, ids }` on the real-time hub topic `model:users`, both with ids only.

::Snippet(file="framework/data-events.ts")

## Options

| Call                                     | Returns              | Example                                      |
| ---------------------------------------- | -------------------- | -------------------------------------------- |
| `all({ where, orderBy, limit, offset })` | `Row[]`              | `db.users.all({ orderBy: { name: "asc" } })` |
| `paginate(page, perPage?)`               | `Page<Row>`          | `db.posts.paginate(2, 50)`                   |
| `orderBy(column, direction?)`            | a query              | `.orderBy("createdAt", "desc")`              |
| `with(...relations)`                     | a query              | `.with("author")`                            |
| `withTrashed()`, `onlyTrashed()`         | a query              | `db.users.onlyTrashed().all()`               |
| `on(event, listener)`                    | a function to remove | `db.posts.on("deleted", audit)`              |
| `db.withSignal(signal)` | a data object | `db.withSignal(ctx.signal).posts.all()` |

## Security

- Column names in `where`, `orderBy` and writes are checked against the model; values are parameters.
- `update` and `delete` on a query need a `where`, and a condition whose value is `undefined` throws, so a missing value never widens a write to the whole table. To mean every row, say so: `` where(sql`1 = 1`) ``.
- `db.sql` cannot put a string into the SQL text. Build names with `ident`, never by joining strings.

## Limits

- Relations load one level deep: `with("posts")`, not `with("posts.comments")`. Load the next level from the result.
- `update` and `delete` refuse `orderBy`, `limit` and `offset`.
- The builder has no joins; write them with `db.sql`.
