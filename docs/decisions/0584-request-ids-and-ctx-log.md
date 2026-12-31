# 0584: Request ids, `ctx.log`, and the framework's own errors

**Status:** accepted, 2026-12-30. Part of [0583](0583-logging.md).

**One id per request.** `requestId(request)` makes a random UUID the first time it is asked for a request and keeps
it in a `WeakMap`. The error id shown on error pages and in JSON errors (0213), which was a fresh UUID per error, is
now that id, so the id a visitor reports finds every log record of the request. An incoming `X-Request-Id` header is
not trusted: a client could make its records look like someone else's.

**`ctx.log`** is the app's logger with `{ requestId }` bound, defined (not enumerable, like `ctx.config`) on every
resolved context by the plugin and by `testContext`. An app whose own context already has a `log` field keeps it.

**The framework's errors go through the logger** where they were `console.error` calls on the server: the default
`log` option of the plugin (server errors, logged as `"server error"` with the request id and the error), failed
scheduled tasks, failing real-time subscribers and background cache refreshes. Their output changes from
`[whippet] error <id>: ...` to the channel's format (a JSON line in production), and the test of the default was
updated. Left as they are: CLI output (it is the command's own output, with `whippet <command>:` prefixes), browser
code, development warnings that `whippet dev` shows, and the startup failures of other agents' modules, which their
owners can move.
