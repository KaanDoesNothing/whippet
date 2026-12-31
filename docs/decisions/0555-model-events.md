# 0555: Model events and `model:<name>` on the real-time hub

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0550](0550-data-layer.md); prepares live queries (item 5 of
[0017](0017-full-stack-framework.md)).

## Decision

- `db.users.on("created" | "updated" | "deleted", listener)` returns a function that removes it. A listener gets
  `{ model, event, ids, rows }` after the write commits; inside a transaction the changes wait for the outermost
  commit and are dropped on rollback (also for a rolled-back savepoint). A listener that throws makes the write's
  call reject after the commit, so a bug is visible rather than swallowed.
- Each committed write also calls `publish("model:<name>", { event, ids })` ([0421](0421-publish-and-the-hub.md)),
  in chunks of 200 ids to stay far below the hub's 16 KiB detail limit. **Ids only, never row data:** the detail
  reaches browsers, and a subscriber may not be allowed to see the row. Live queries will reload through their own
  authorized query.
- A soft delete is `deleted`; `restore` is `updated`. Writes that touch no row emit nothing.
- `publish: false` on a model turns publishing off (for example tokens or audit tables); listeners still run.
- Only "after" events. "Before" hooks that can change or cancel a write are left out: they hide behaviour in the
  model, the kind of magic 0550 avoids; validation happens at the edge with forms.
- The same change is also emitted through `whippet-lang/events` (decisions 0570 to 0579) as `model:<name>.<event>` (for example
  `model:users.created`) with `{ model, event, ids }`, so app listeners, queued or not, can react without importing
  the data object. Ids only, for the same reason as the hub.

## The notifications table

`whippet-lang/notifications` keeps its `whippet_notifications` table as a model, `notificationsModel` (snake_case
column names kept). The SQLite store creates the table from it when it is missing, and an app that lists it among
its `defineData` models gets the table in `whippet make:migration` like any other.
