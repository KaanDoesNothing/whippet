# 0427: WebSocket security

**Status:** accepted, 2026-12-30.

- **Origin.** Browsers send cookies with a WebSocket handshake from any site and do not apply CORS to it, so the
  upgrade (a GET) gets 0102's rules for every method: `crossSiteCheck(options, "all")`, with `allowOrigins` but never
  `skip`. A refused upgrade throws `Forbidden` from `beforeHandle`, so the plugin's error hook answers 403 before Bun
  upgrades anything. The browser test opens a socket from another origin and sees it refused.
- **`upgrade` hook.** Throwing (`Forbidden`, `redirect`) or returning `false` refuses with 403.
- **Size.** `maxMessage` per route, default `realtime.maxMessage` (`"64kb"`, read by the shared `parseSize`). Bun's
  own `maxPayloadLength` (16 MiB) stays the outer limit; larger frames never reach the route.
- **Rate.** A fixed window per connection, default 60 messages per 10 seconds.
- **Close codes.** 1003 binary, 1007 not JSON or not matching `body`, 1008 rate limit or `Forbidden` in `message`,
  1009 too large, 1011 a hook threw (logged with an id; the reason says only "Internal error.").
