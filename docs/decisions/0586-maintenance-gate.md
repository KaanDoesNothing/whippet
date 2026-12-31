# 0586: The maintenance gate and `app/pages/503.whip`

**Status:** accepted, 2026-12-30. Part of [0585](0585-maintenance-state.md).

The plugin adds one `onRequest` hook after the health endpoint, `public/` files, page styles, assets and the
framework's scripts, and before routing. Prerendered pages are answered by the built server before the app (0165).
So while the app is down, health checks (0303), static and prerendered files keep working, and pages, server routes,
live actions and form posts get a 503.

- HTML requests get `app/pages/503.whip` rendered with its layouts and the request's context, or a built-in page
  with the stored message (escaped). `/api/...` and requests that accept JSON and not HTML get
  `{ status: 503, error }`. `Retry-After` is set when `--retry` was given; every answer is `no-store`. A 503 page
  that fails falls back to the built-in one.
- `503.whip` is special like `404.whip` and `error.whip` (0213), only at the root of `app/pages`: it is not a route.
- **Bypass:** a request for `/<secret>` (compared by hash, in constant time) gets a 303 to `/` and the cookie
  `whippet_maintenance=<hash>; HttpOnly; SameSite=Lax; Max-Age=43200` (`Secure` in production). Requests with that
  cookie pass. The secret itself never appears in a cookie or in storage.
- **Reads:** the state is cached for one second, one read at a time; when storage fails, the last known state is
  kept, so a storage outage neither takes the app down nor brings it up.

Not chosen: a config option to turn the gate off. When nobody ran `whippet down`, the gate costs one cached read per
second and nothing per request.
