# 0104: The `whippet-lang/auth` helpers

**Status:** accepted, 2026-12-30. Implements the helpers of [0006](0006-sessions-and-auth.md).

- `requireSession(ctx)` takes anything with a `session` (the route context, `whippet`, `ctx` in `@server`) and
  returns the data or throws `redirect(loginPath)`. `loginPath` comes from the plugin option `auth.loginPath`
  (default `/login`, checked with `redirect()` at startup) and is exposed as `session.loginPath`, so the helper
  needs no global configuration.
- `requireRole(ctx, role | roles, loadRole)` **takes a loader** that returns the user's current role, and calls it
  on every check. The role is never read from the session, so with the cookie store (which cannot be revoked) a
  demotion still takes effect on the next request. The two-argument form sketched in 0006,
  `requireRole(ctx, "admin")`, would have to read the session copy or a hidden global loader; an explicit loader
  is clearer and makes the stale-role mistake impossible. When the loader returns `null` or `undefined` (user
  deleted or disabled), the session is cleared and the visitor is redirected to the login path. A wrong role
  throws `Forbidden`.
- `Forbidden` (branded with `Symbol.for("whippet-lang.forbidden")`, in `src/server/forbidden.ts`) is answered by
  the plugin with a generic 403 page, also in production, since it is not a server fault.
- `hashPassword` is `Bun.password.hash` (argon2id). `verifyPassword(password, hash | null)` verifies against a dummy
  hash, created once, when `hash` is null, and then returns false, so unknown accounts take as long as known ones.
- `rateLimit({ window, max, key })` returns a `beforeHandle` hook. It counts fixed windows in memory, per process,
  and answers `429` with `Retry-After` when over. The default key is the client IP from Bun's server (`"unknown"`
  without one, as in `app.handle()` tests); behind a proxy, pass a key that reads the proxy's header, or the account
  name. Finished windows are swept once per window, so memory is bounded by the keys seen in one window. A shared
  store for several processes is a later option.

**Update (0705):** `rateLimit` counts in the app's storage when it is shared (SQLite, Redis, Postgres); see [0705](0705-shared-rate-limits.md).
