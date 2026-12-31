# 0429: Real-time example, tests and open points

**Status:** accepted, 2026-12-30.

## Example

`examples/realtime` (the brief's examples stay untouched): a chat room with a listening live component, a WebSocket
route posting to the same room, an About page without live components, smooth navigation and a strict Content
Security Policy. Added to `bun run e2e` and to the typecheck script.

## Tests

- `packages/whippet/test/realtime/`: tokens, hub, broker, replay, stream checks (forged token, another key, a
  snapshot as a token, another identity, expiry and build, cross-site, sizes, 503), coalescing, refresh (guard and
  identity checked again, rate limit), the compiled `listen` line, socket routes through a real server (origin,
  `upgrade`, schema, size, rate, handler failure), and the dev proxy.
- `examples/realtime/test/realtime.e2e.ts` (Chromium, two browser contexts): messages cross between visitors, typed
  text and focus survive a push, a burst arrives complete, the WebSocket posts and hears the room, a cross-site
  WebSocket is refused, navigation closes and reopens the stream, and a forged and a borrowed token are refused from
  inside the page.

## Open points for review

1. `listen` is new syntax (0420).
2. Socket routes skip `_middleware.ts` (0426).
3. No `redisBroker()` yet (0425).
4. A refresh is one request per component, so a topic with very many viewers multiplies load. Rendering on the
   server per stream was not chosen because the browser, not the server, holds each component's snapshot.
5. The docs site build and its accessibility checks were not run with this change (shared resources); the guide uses
   only `Snippet` of example files.
