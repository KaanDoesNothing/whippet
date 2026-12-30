---
title: whippet-lang/auth
description: requireSession, requireRole, hashPassword, verifyPassword, rateLimit and Forbidden.
imports:
  Snippet: ../../../components/Snippet.whip
---

Small sign-in helpers that are easy to get subtly wrong: timing leaks, stale roles, unbounded tries. Apps that do their own auth never load this module. [Sessions and sign-in](/guides/sessions) shows them working together.

## requireSession(ctx)

Returns the session data, typed as `Session`, or throws a redirect to the login path (the config's `auth.loginPath`, default `/login`), which the plugin answers with 303. `ctx` is anything with a `session`: `ctx` in `@route` and `@server`, or `{ session }` in an Elysia route.

::Snippet(file="examples/site/app/pages/users/me.whip")

## requireRole(ctx, role, loadRole)

Requires a signed-in user whose **current** role is `role`, or one of an array of roles, and returns the session data.

- `loadRole(session)` returns the user's role as stored now, or a promise of it. It runs on every call; the role is never read from the session, so a demotion takes effect on the next request even with the cookie store.
- When it returns `null` or `undefined` (the user is gone or disabled), the session is cleared and the visitor redirected to the login path.
- A signed-in user without the role gets a `Forbidden` error, which the plugin answers with a 403 page, also in production.

::Snippet(file="framework/app/server.ts")

## hashPassword(password)

Hashes a password with `Bun.password` (argon2id, with a random salt) and returns the string to store. Never store the password itself.

## verifyPassword(password, hash)

Resolves `true` when `password` matches `hash`. Pass `null` for an unknown user: the password is then checked against a dummy hash and the result is `false`, so the response takes as long as for a real account and does not reveal which accounts exist.

## rateLimit(options)

Returns a hook for Elysia's `beforeHandle` that allows `max` requests per key in each fixed `window`, and answers the rest with 429 and a `Retry-After` header.

| Option | Meaning |
| --- | --- |
| `window` | Length of a window: seconds, or a string such as `"15m"` |
| `max` | Requests allowed per key and window, a whole number of at least 1 |
| `key` | Who is counted, from the route context. Defaults to the client's IP address as Bun sees it, which behind a proxy is the proxy. Read the address your proxy forwards, or use the account name. |

Counts live in memory, in one process: several instances each count on their own, and a restart resets them. Finished windows are cleaned up once per window, so memory is bounded by the keys seen in one window.

## Forbidden and isForbidden(error)

`throw new Forbidden()` from any route or load makes the plugin answer 403 with a generic page. `isForbidden` recognises it, also across two copies of the package.
