# 0426: WebSocket routes

**Status:** accepted, 2026-12-30. Checked against Elysia 1.4's WebSocket page and its Bun adapter source.

A file named `socket.ts` (or `.js`) under `app/api` is a WebSocket route at its file's URL, by the existing rule that
the URL is the path under `app/` (`app/api/rooms/[room]/socket.ts` is `/api/rooms/:room/socket`). Its default export
is `defineSocket({ body, maxMessage, rateLimit, upgrade, open, message, close })` from `whippet-lang/realtime`: a
`define*` function that returns a frozen descriptor and starts nothing (conventions.md). The file name marks the
kind, so the plugin knows at startup, without importing anything, to register Elysia's `ws()` instead of the HTTP
methods; the module is imported on the first upgrade, as server routes are.

- `socket` in the hooks has `id`, `ctx` (resolved at the upgrade), `params`, `send(json)`, `close()`,
  `subscribe(topic)` and `unsubscribe(topic)`. Subscribed sockets receive `publish()` as `{topic, detail}`, so pages
  and sockets share one way to broadcast.
- Messages are JSON text. Elysia is given `body: t.String()` so it does not parse JSON itself; the route checks the
  size first, then the rate limit, then parses and checks `body` with the same no-coercion check as action
  arguments.
- `_middleware.ts` does not run for socket routes: a middleware answers with a `Response`, which an upgrade cannot
  return through Elysia's `beforeHandle`. Authorize in `upgrade`. Raised as an open point.
- `ctx` is not resolved again while a socket is open; documented.
