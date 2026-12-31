# 0561: Account stores

**Status:** accepted, 2026-12-30.

- **`AccountStore`** is a small interface: users (find by id or address, create, update, delete) and tokens (save,
  find by kind and hash, update, delete one, delete a user's of one kind, list). Methods may be sync or async.
  `createUser` and an address change answer `null` when the address is taken, so a unique index decides races.
- **Built in:** `memoryAccountStore({ users })` (seeded users get their password hashed on first use; for tests and
  examples) and `sqliteAccountStore(db)`, which takes `defineDatabase()`'s result or a `bun:sqlite` database and
  creates `whippet_users` and `whippet_tokens` when missing, like `sqliteStore` does for sessions. No migration file:
  the tables belong to the framework.
- **Users** carry `id` (a string: UUIDs in SQLite), lower-case `email`, `name`, `passwordHash` (`null` for users who
  sign in only by link, code or OAuth), `emailVerifiedAt`, `authVersion` (0563) and `data` for the app's own fields.
- **Data layer.** `whippet-lang/data` (0550 to 0559) was built at the same time. The store interface is the seam: a
  `dataAccountStore` over `defineModel` can implement it without touching the accounts code. Left as a follow-up
  until the data layer's API settles; the `app` template already keeps notes in a model next to the accounts tables.
