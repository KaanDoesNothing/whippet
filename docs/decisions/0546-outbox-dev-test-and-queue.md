# 0546: The outbox in tests and development, and the queue

**Status:** accepted, 2026-12-30. Part of [0540](0540-email-entry-and-config.md).

## The outbox

An app under `bun test` or `whippet dev` must never mail real people by accident. So outside production
(`NODE_ENV !== "production"`, the plugin's own rule) the mailer's transport is an in-memory outbox, whatever
`transport` says; `outbox: false` sends for real in development, for a local catcher. The configured transport is
still parsed, so a typo fails in development, not on the first deploy. Production always uses the real transport.

- Tests read it with `mailer().outbox`: `messages` (newest last, the last 100) and `last(address)`. The `test`
  transport is the same outbox, usable even in production for an example.
- Under `whippet dev`, the terminal prints `whippet: email to ... kept in the dev outbox (DevTools, Emails).` and
  the DevTools list the messages (0549). Under `bun test` it stays quiet.
- `whippet task run` follows the same rule, so a task sends for real only with `NODE_ENV=production`.

## The queue

`queue: true` (or `{ interval, maxAttempts, worker }`) makes `send` store the rendered message under
`email:queue:<time>-<uuid>` in the app's storage (0400) and return `{ queued: true }`. A worker in the server (started
with the engine, `unref`ed) delivers due entries every `interval` (10 s). Failures wait 1, 4, 16 ... intervals (at most
six hours); after `maxAttempts` (8) or a permanent failure the entry moves to `email:failed:` with the reason, and the
server logs it. `flush()` delivers due entries now, one flush at a time per process.

Storage has no compare-and-set, so delivery is at least once, and several processes sharing the queue may send an
entry twice. `worker: false` on all but one process avoids that; the guide says so. The scheduled-tasks machinery
(0418) was considered for the worker, but it is cron-based (minutes) and a project need not have a tasks folder, so
the worker is a plain timer. In tests and development the queue is skipped and messages go to the outbox at once.

**Update (0579):** the queue described here was replaced by the built-in job `email:send`; the email API is unchanged.
