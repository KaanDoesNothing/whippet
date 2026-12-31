# 0405: The `storage` option, `ctx.storage` and `storage()`

**Status:** accepted, 2026-12-30. Follows `docs/conventions.md` (per-request values on `ctx`, no `useX`).

`storage: { cache: { driver: "fs", base: ".whippet/cache" }, data: { driver: "sqlite", path: "..." } }` mounts
drivers by name; a driver object may be passed instead. Paths are relative to the project root. A memory driver is
mounted at `""` unless the option mounts one there. An unknown driver or a missing field stops startup with
`whippet: storage.<mount>: <problem>`.

The plugin builds the storage once and:

- adds it to every request's context as `ctx.storage` (`whippet.storage` in Elysia routes), non-enumerable like
  `ctx.session`, so spreading a context never copies it;
- makes it what `storage(base?)` from `whippet-lang/storage` returns, for tasks and plain modules. Like `content()`,
  the app created last wins; before any app exists it is a memory storage of its own, so scripts and tests work.

`config` and `storage` are reserved on the context, like `session`: an app whose `context` returns a field with one
of those names gets an error naming it. Drivers are closed when the server stops.
