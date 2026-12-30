# 0132: The sign-in example in `examples/site`

**Status:** accepted, 2026-12-30. Shows [0006](0006-sessions-and-auth.md) and [0104](0104-auth-helpers.md) in a
fresh project; the docs' "Sessions and sign-in" guide quotes it.

## What it has

- `app/pages/login.whip`: a plain `<form method="post" action="/login">`, so signing in works without JavaScript.
  Its `@route` takes `query: t.Object({ failed: t.Optional(t.Literal("1")) })` to show "Wrong email or password."
- `app/server.ts` (decision 0130): `POST /login` checks the password with `verifyPassword` (unknown addresses
  against the dummy hash), then `session.set({ userId, name })` and a 303 to `/users/me`; `POST /logout` calls
  `session.clear()` and redirects home. The login route has `rateLimit({ window: "15m", max: 10 })` keyed by the
  lower-cased address.
- `app/pages/users/me.whip` is guarded with `load me = requireSession(ctx)` in `@route`; the layout links to it.

## Choices

- **A failed sign-in redirects to `/login?failed=1`** (post, redirect, get) instead of rendering the form with
  `401`. A page with `@route` is rendered by the router, not by `render()` from a hand-written route (0110), and a
  redirect keeps the browser's back button and reload harmless. The message does not say which part was wrong.
- **The rate limit is keyed by the account**, not the IP address: behind a proxy every visitor shares the proxy's
  address (0104), and keying by account also keeps the example's tests independent. A real app may want both.
- **Demo users, one shared demo password.** The two users live in memory in `app/users.ts`; the password is
  `DEMO_PASSWORD` or the fixed value `demo-password`, marked demo-only in the code and on the page. It is hashed
  once, lazily, with `hashPassword`, as if it had been stored when set. No database keeps the example free of setup.
- **The session holds `userId` and `name`.** The cookie store cannot be revoked, so nothing in it grants access by
  itself; an example with roles would use `requireRole` with a loader (0104).

## Tests

`examples/site/test/same-pages.test.ts` runs the same sign-in flow against both apps: the right password sets the
cookie and shows the account page, a wrong password and an unknown address redirect without a cookie, sign-out
removes the cookie, cross-site and same-site posts are refused with 403 (with and without `Sec-Fetch-Site`), the
eleventh try within the window gets 429, and a cookie made by one app is valid in the other. The fresh project is
created with `dev: true` there: under `bun test` the drop-in app is not in production either, so both use the
`whippet_session` name without `__Host-`, and their `Set-Cookie` lines can be compared with the value masked.
