# 0568: Protections handlers cannot turn off

**Status:** accepted, 2026-12-30. Makes "Security stays built in" of [0017](0017-full-stack-framework.md) concrete.

Each is tested with a malicious handler, hook or provider in `packages/whippet/test/accounts/security.test.ts`:

- **Fixation:** sign-in always calls `session.set` (a new id) after the handler, and binds the session to the user
  read again from the store, so an invented user object signs nobody in.
- **Rate limits** per client (five times `max`) and per address (`max`) run before any handler; `max` is 1 to 100,
  never off.
- **Constant time:** when the sign-in handler answered without calling `verifyPassword`, a dummy argon2 check runs.
  Reset, magic link and code requests answer before looking anything up; that work runs after the response.
- **Generic messages:** handler exceptions and provider failures become "Wrong email or password." and the error goes
  to `log`. `after*` redirects must be local paths.
- **Token expiry** is checked on every use, and lifetimes have ceilings (reset 1 day, confirmation 7 days, link and
  code 1 hour, remember 400 days, API tokens 366 days).
- **Cross-site** checks run on every accounts post, even with `crossSite: false`.
