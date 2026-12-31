# 0428: `whippet dev` passes streams and WebSockets to the app

**Status:** accepted, 2026-12-30. Amends [0120](0120-dev-server-process-model.md), which proxied requests only.

- **Streams.** The proxy already returned non-HTML responses as they came, but Bun's 10-second idle timeout closed a
  quiet event stream, and a browser closing the stream left the request to the app open. The proxy now lifts the
  timeout for `text/event-stream` answers and passes the browser's `request.signal` to the request to the app.
- **WebSockets.** An upgrade request is accepted by the dev server itself (`Bun.serve` `websocket` handlers, in
  `src/cli/dev-socket.ts`) and a second socket is opened to the app with the browser's headers, minus the hop-by-hop
  ones. Bun's `WebSocket` client accepts `headers`, including `Host` and `Origin` (checked), so the app's origin and
  session checks see the browser's request. Messages sent before the app's socket opens wait in order; closing either
  side closes the other with its code. Restarting the app closes the sockets; clients reconnect.

Tested end to end with a stand-in framework: an event that arrives after 11 seconds of silence, and a socket that
sees the browser's `Host`, `Origin` and cookie and relays a 4001 close.
