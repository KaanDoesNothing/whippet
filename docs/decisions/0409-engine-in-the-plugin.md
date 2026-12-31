# 0409: The server engine in the plugin, and its lifecycle

**Status:** accepted, 2026-12-30.

Storage, runtime config, route rules and tasks are one module (`src/engine.ts`) created once by `whippet()` from the
options `storage`, `routeRules`, `runtimeConfig`, `tasks` and `scheduledTasks` (`BaseOptions` extends
`EngineOptions`). Every option is checked there, so a mistake stops startup. The plugin calls into it at four points:
the context (`ctx.config`, `ctx.storage`), one `onRequest` hook (redirects, preflights, headers), the page and server
route handlers (the cache), and the per-page head slot (the public config tag). `createApp` mounts `app/tasks` when
it exists, like `app/api`.

Scheduled tasks start in `onStart`, so only a listening server runs them: tests that call `app.handle`, the prerender
pass of `whippet build` and `whippet task run` never start the schedule. They stop in `onStop`.

Elysia 1.4's Bun adapter calls `onStop` hooks without awaiting them, so waiting for running tasks cannot live in the
hook. `stopGracefully` (0304) waits for them after the server has stopped, within the same shutdown timeout.
