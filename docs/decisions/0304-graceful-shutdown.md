# 0304: Graceful shutdown

**Status:** accepted, 2026-12-30. Item 7 of [after milestone 9](../plans/after-milestone-9.md).

## Decision

`stopGracefully(app, timeout)` (`src/cli/shutdown.ts`) calls Elysia's `app.stop(false)`, which calls Bun's
`server.stop(false)`: the server stops accepting connections, closes idle keep-alive connections, and resolves once
the requests in flight are answered; Elysia then runs the app's `onStop` hooks. If that takes longer than the
timeout, `server.stop(true)` closes what is left (slow requests, open streams) and the hooks still run.

- **`whippet start`** used `app.stop(true)` on Ctrl+C, which cut requests in flight; it now stops gracefully.
- **`bun dist/server.js` and the executable** stop gracefully on SIGTERM and SIGINT and then exit with 0; a second
  signal exits at once with 1. The generated entry passes `main: import.meta.main` to `serveBuilt`, so the
  handlers are installed only when the bundle is the process's entry, not when `whippet start` imports it (it has
  its own) or a test does.
- The timeout is `WHIPPET_SHUTDOWN_TIMEOUT` in milliseconds, default 8000: below the 10 seconds `docker stop` waits
  before SIGKILL, so the server closes its connections itself. Kubernetes waits 30 seconds by default; set the
  variable higher there if requests may take longer.

## Testing

On Windows, Bun's `kill("SIGTERM")` terminates a child process without delivering a signal, so the handlers are
tested in process with `process.emit`, and `stopGracefully` with a real server: a slow request finishes, a request
that never answers is closed after the timeout. A signal sent to a real container is not tested here.
