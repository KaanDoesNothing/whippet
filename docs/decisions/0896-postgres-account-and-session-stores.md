# 0896: Postgres account and session stores

**Status:** accepted by the lead, 2027-01-01 (the user left the design to Claude). Answers finding 2 of
[0870](0870-dogfooding-findings.md) (medium), for accounts and sessions. Follows [0561](0561-account-stores.md),
[0101](0101-session-stores.md) and the naming of [0623](0623-store-factory-names.md). No new dependency.

## Decision

- **`postgresAccountStore(db)`** in `whippet-lang/accounts` and **`postgresSessionStore(db, { table? })`** in
  `whippet-lang/session`, named `<backend><Thing>`. Both take the app's `defineData({ url: "postgres://..." })`
  object, typed structurally as `PostgresDatabase` (`dialect`, `sql`, `transaction`), so they use the app's pool,
  telemetry and cancellation, always on `db.primary`: a session read right after it was written must never come from
  a replica that lags. A data object of another dialect, or anything else, is a `TypeError` naming the SQLite store
  to use.
- **Same contract, same tables.** `whippet_users`, `whippet_tokens` and `whippet_sessions`, with the columns of the
  SQLite stores: times as `bigint` milliseconds (read back as numbers), JSON as `jsonb`. One contract test file per
  store kind runs the memory, SQLite and Postgres stores through the same cases (`test/accounts/stores.test.ts`,
  `test/session/stores.test.ts`); the Postgres cases run when `WHIPPET_TEST_POSTGRES_URL` is set, as the data layer's
  do, plus an app that signs up, signs in on a second browser and signs out everywhere with both stores in Postgres.
- **Tables on first use, no migration file**, as for SQLite (0561): the tables belong to the framework. Several
  processes start together on one database, and `CREATE TABLE IF NOT EXISTS` is not safe under concurrency in
  Postgres, so the statements run in one transaction holding `pg_advisory_xact_lock(hashtext(name))`. A failure (the
  database not up yet) is tried again on the next call instead of being remembered.
- **Unique address** by the `UNIQUE` index: SQLSTATE 23505 answers `null` from `createUser` and an address change,
  so a race between two sign-ups has one winner, as the contract requires.
- **Tokens go with their user** (`ON DELETE CASCADE`).
- **Statements** are built with the data layer's `sql` tag: every value is a parameter, the table name an `ident`
  checked as an identifier (at most 50 characters for sessions, so the index name fits Postgres's 63).

## Not done

- Notifications still take a SQLite database (`notifications.database`); 0870's proposal to accept a Postgres data
  object there is left open. The tracker keeps its SQLite file for them. **Done** in
  [0900](0900-postgres-notifications.md).
- No `cleanup` schedule: as with SQLite, expired sessions are swept at most once a minute on writes.
