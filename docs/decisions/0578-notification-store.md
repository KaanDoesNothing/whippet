# 0578: Where notifications are stored

**Status:** accepted, 2026-12-30.

The data layer (0550s, built at the same time) had no `defineModel` yet, so the database channel has its own small
store interface with two implementations: memory (development and tests) and SQLite, a `whippet_notifications`
table created with `CREATE TABLE IF NOT EXISTS` and indexed by user and time. `notifications: { database }` takes
`"memory"`, a file path, or the app's `defineDatabase` result (anything with a `sqlite` handle), so the inbox can
live next to the app's own tables. The default is `data/whippet.sqlite` in production and memory otherwise.

Once models exist, a model-backed store can implement the same interface; the public functions do not change.
