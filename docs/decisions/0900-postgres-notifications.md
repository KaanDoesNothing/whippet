# 0900: Notifications in Postgres

**Status:** accepted by the lead, 2027-01-01. Closes the rest of finding 2 of
[0870](0870-dogfooding-findings.md) (medium), left open by [0896](0896-postgres-account-and-session-stores.md).
Builds on [0578](0578-notification-store.md). No new dependency.

## Decision

- **`notifications.database` accepts the app's Postgres data object**, `defineData({ url: "postgres://..." })`,
  next to `"memory"`, a SQLite file and a SQLite `defineDatabase`. It is checked structurally, as the account and
  session stores check it (`PostgresDatabase`), and always runs on `db.primary`, so a notification just stored is
  never listed from a replica that lags.
- **Same table, Postgres types.** `whippet_notifications` with the SQLite store's columns; times are `bigint`
  milliseconds, `data` is `jsonb`. Created on first use under an advisory lock, as in 0896, and tried again after
  a failure.
- **A migrated `INTEGER` table is refused, with the fix.** `notificationsModel` declares its times as
  `t.Integer()`, which is `INTEGER` (32 bits) in Postgres: a migration made from it would store nothing, since
  every millisecond time overflows. The store reads the column type once, and answers an `Error` with the
  `ALTER TABLE ... TYPE BIGINT` to run. Changing the model's column type would change the SQLite migrations of the
  apps that list it, so the model stays as it is and the guide says to leave it out of a Postgres app's models.
- **A SQLite `defineData` object** is refused with a message that says to pass its `defineDatabase`: the data
  object has no handle the synchronous SQLite store could share.
- **The inbox functions answer promises.** `listNotifications`, `countUnread`, `markAsRead` and
  `deleteNotifications` now answer `Promise<...>`; the store interface allows either. This is a breaking change of
  their types, taken because a Postgres query cannot answer synchronously and a `T | Promise<T>` return would make
  every caller check both. What keeps working: a `load` awaits its value, so `load items = listNotifications(...)`
  is unchanged; with the memory and SQLite stores the change is made before the promise is returned, so an action
  that forgot the `await` still stores it. What breaks: TypeScript that indexes the result directly
  (`listNotifications(id)[0]`), which `whippet check` and `tsc` now report. The examples, the docs sample and the
  tests await.
- **One contract test** runs memory, SQLite and Postgres through the same inbox cases
  (`test/jobs/notifications.test.ts`); the Postgres cases run when `WHIPPET_TEST_POSTGRES_URL` is set, plus a
  second store on the same database reading the first one's notifications. The tracker keeps its notifications
  next to its accounts: in Postgres when `DATABASE_URL` is a Postgres URL.

## Not done

- `notificationsModel` still declares `INTEGER` times, so it cannot create the Postgres table through a migration.
  A `t.Integer({ format: "int64" })` column kind in the data layer would fix both; it is a data-layer decision.
