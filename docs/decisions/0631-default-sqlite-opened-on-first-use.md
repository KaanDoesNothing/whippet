# 0631: The default SQLite file of jobs and notifications opens on first use

**Status:** accepted, 2026-12-31. Changes [0575](0575-jobs-config-and-cli.md) and [0578](0578-notification-store.md) in one detail.

## The problem

In production, `jobs` and `notifications` default to `data/whippet.sqlite`. Both opened it when the plugin was set
up, so every production app created the file and held it open, even one with no jobs and no notifications. The
handle is closed by `engine.stop()`, which Elysia calls only for an app that listened. An app used through
`app.handle()` (tests, `whippet build`'s prerendering in the same process) never closes it, and on Windows the
project folder then cannot be removed: several suites failed with `EBUSY` while deleting their temporary folders
after every assertion had passed.

## Decision

When the option names a file (the default, or a path), the backend and the store are made on first use: the first
job added, leased or listed, or the first notification stored or read, opens the file. `close()` closes it only if
it was opened. A backend object or the app's own database is used as given, as before.

An app that uses jobs or notifications behaves as before; the file appears with the first use instead of at
startup. Migrations or tools that expect the file to exist at startup would see it later; none in the repository do.

## Not chosen

- **Retrying the removal in tests:** the handle stays open until the process exits, so a retry only waits.
- **Closing through Elysia's stop hooks from tests:** Elysia runs them only for a listening server, and reaching
  into its event list would tie the tests to its internals.
