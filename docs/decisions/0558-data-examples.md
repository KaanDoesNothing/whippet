# 0558: The examples move to models

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0550](0550-data-layer.md).

## Decision

- **`examples/site`:** `app/users.ts` defines a `users` model and queries it through `defineData` over an in-memory
  SQLite database, created from the model with `createTablesSql` and filled with the two demo users on first use, so
  the example still needs no setup. `listUsers` and `findUser` became asynchronous; the pages await them
  (`load user = (await findUser(params.id)) ?? notFound()`), and so does `GET /api/users/:id`. `seedUsers` stays a
  plain array for the accounts store, which is built synchronously at startup.
- **create-whippet `app` template:** `app/models.ts` defines `notes` (users belong to the accounts system's
  `whippet_users` table, decisions 0560 to 0569); `app/db.ts` exports `database` (for sessions and the accounts store) and, by
  default, `defineData({ database, models: { notes } })` for `whippet db` and `whippet make:migration`. Its first
  migration, `0001-create-notes.sql`, and `.snapshot.json` were written by `whippet make:migration`.
- `examples/admin` is the brief's acceptance example and stays as it is.

The accounts work changed the same files at the same time; the edits were kept to the data functions and their
callers.
