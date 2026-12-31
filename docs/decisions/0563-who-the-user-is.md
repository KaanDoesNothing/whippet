# 0563: Who the request's user is

**Status:** accepted, 2026-12-30.

- **Session data** written by accounts holds `userId` (a string) and `authVersion`, plus what
  `accounts.session(user)` returns. `Session` stays the app's own type; the write goes through one commented cast.
- **Once per request**, in the plugin's resolve step, the user is loaded: from the session (dropped, and the session
  cleared, when the user is gone or its `authVersion` changed), else from a remember cookie, else, under `/api`, from
  a Bearer token. A session the app wrote itself (no `authVersion`) is left alone.
- **`authVersion`** goes up on "sign out everywhere", a password change or reset, and a copied remember cookie. That
  ends cookie sessions too, which otherwise cannot be revoked (0100).
- **Synchronous reads.** Because the user is loaded first, `currentUser(ctx)`, `requireUser(ctx)` and `can(...)` are
  synchronous and work in templates.
- **Templates without `ctx`.** Template expressions do not see `ctx` (only `@route` does), so pages and live actions
  run inside an AsyncLocalStorage scope holding the context, and `can("update", post)` and `currentUser()` read it.
  The conventions allow module helpers that read the request this way when documented.
- `requireUser` redirects to the sign-in page, except under `/api`, where it throws `Unauthorized` (0567).
