---
title: Sessions and sign-in
description: Session stores, sign-in with accounts, requireSession and requireRole, rolling sessions and the cookie.
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Whippet has sessions and sign-in helpers built in, so an app does not have to write its own cookie handling, password hashing or cross-site checks. This page follows the sign-in of `examples/site`, which is tested against both a fresh project and an existing Elysia app.

Sessions are off until the config has a `session` option. `session: {}` keeps them in an encrypted cookie for 8 hours:

::Snippet(file="examples/site/whippet.config.ts")

Then say what a session holds, by adding fields to the `Session` interface, as you do for `Context`. Keep it small: ids, not whole records.

::Snippet(file="examples/site/app/session.ts")

Now `session.data` is typed in routes, `ctx.session.data` in `@route` and `@server`, and `session.set()` checks what you store.

## How it works

### Two kinds of store

| Store | Where the data lives | Ending a session at once |
| --- | --- | --- |
| `"cookie"` (the default) | In the cookie, encrypted with AES-256-GCM. At most about 4 KB. | No. It is valid until it expires. |
| `sqliteSessionStore(db)`, `postgresSessionStore(db)`, or your own store | On the server. The cookie holds only a random token; the database holds its SHA-256 hash. | Yes: delete the row. Signing a user out everywhere is one query. |
| `memorySessionStore()` | In the process's memory. Lost on restart, not shared between processes. | Yes |

The cookie suits small apps without a database, where a session grants little. Use `sqliteSessionStore` for roles, admin areas and anything where losing access must take effect at once, `postgresSessionStore` when several machines share one Postgres database, and `memorySessionStore` for tests and development.

A server store needs one line in the config. The table `whippet_sessions` is created when missing:

::Snippet(file="framework/config-sqlite.ts")

With a server store, signing a user out on every device is a query, because each session is a row:

::Snippet(file="framework/sign-out-everywhere.ts")

A custom store is an object with `get`, `set` and `delete`, synchronous or async. See [whippet-lang/session](/reference/session).

### The session in a request

| Member | What it does |
| --- | --- |
| `session.data` | The session's data, typed as `Session`, or `null` when signed out |
| `await session.set(data)` | Signs in: starts a new session under a **new id**, replacing any current one. A new id on every sign-in prevents session fixation. |
| `await session.clear()` | Signs out: deletes the session and removes the cookie |
| `await session.regenerate()` | Moves the data to a new id and keeps the expiry. Use it after a change of privileges. |
| `session.id` | A public id, or `null`. Never the cookie's value, so it is safe in logs. |
| `session.loginPath` | Where `requireSession` sends signed-out visitors: the config's `auth.loginPath`, default `/login` |

It is `session` in every Elysia route of an app that uses the plugin, `ctx.session` in `@route` and `@server`, and `session` in the argument of the config's `context` function, so `context` can load the user.

### A complete sign-in

The example signs visitors in with [accounts](/guides/accounts): ready sign-in and sign-out pages, moved to `/login` and `/logout`. Its two users live in memory with one demo password, so it runs without a database:

::Snippet(file="examples/site/app/accounts.ts")

::Snippet(file="examples/site/app/users.ts")

- The sign-in page is a plain form, so signing in works without JavaScript.
- On success it calls `session.set()`, which gives the visitor a new session id, and answers with a 303, so reloading the next page does not post the form again.
- Passwords are hashed with `hashPassword()` (argon2id). A failed attempt takes as long whether or not the account exists, and the message does not say which part was wrong.
- Tries are rate limited per address and per client. The [accounts guide](/guides/accounts) lists every protection under "Security".
- Signing out is a POST, not a link: a GET must never change state, and the cross-site check only covers other methods.

A page for signed-in visitors calls `requireSession` in its `@route`. It returns the session data, or redirects to the login page:

::Snippet(file="examples/site/app/pages/users/me.whip")

The site's own routes live in `app/server.ts`. `defineServer` gives the function an app that already has the Whippet plugin, so `session` is typed in its routes. The example has none yet, since accounts brings sign-in and sign-out:

::Snippet(file="examples/site/app/server.ts")

An existing Elysia app passes the same config and applies the same function to its own app, right after `.use(whippet(...))`:

::Snippet(file="examples/dropin/app.ts")

### Roles: always load the current one

A role stored in the session is a copy from the moment of sign-in. With the cookie store, that copy cannot be taken back. So `requireRole` does not read it: it takes a function that loads the user's current role, and calls it on every check.

::Snippet(file="framework/app/server.ts")

- When that function returns `null` or `undefined` (the user was deleted or disabled), the session is cleared and the visitor is sent to the login page.
- A signed-in user without the role gets a 403 page.
- A demotion takes effect on the very next request, with either store.

Do the same in your own checks: anything that grants access should come from the database, not from the session. Store ids in the session, not permissions. A layout can run the check for a whole folder; see [layouts](/guides/layouts).

### Rolling sessions

`rolling: true` renews a session's expiry on activity, at most once a minute, so active visitors stay signed in. The cost, with the cookie store: a session that keeps being used never expires and can never be revoked, so `maxAge` no longer limits how long a stolen cookie works. Turn it on with a server store, where you can delete sessions, or leave it off and let visitors sign in again after `maxAge`.

## Options

`session` in `whippet.config.ts`:

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `store` | `"cookie"` or a `SessionStore` | `"cookie"` | `sqliteSessionStore(db)` |
| `maxAge` | seconds or a duration string | `"8h"` | `"2d"` |
| `rolling` | boolean | `false` | `true` |
| `cookieName` | string | `"whippet_session"` | `"acme_session"` |

`auth.loginPath` (default `/login`, or the accounts sign-in page) is where `requireSession` and `requireRole` send signed-out visitors.

## Security

### Cross-site requests

Browsers attach cookies to a form posted from another site, so without a check, any page on the web could post to `/logout`, or worse, as your signed-in visitor. The plugin refuses POST, PUT, PATCH and DELETE requests to every route of the app unless they come from a page of the same origin, using the `Sec-Fetch-Site` and `Origin` headers. The answer is 403. No token is needed, so plain forms work unchanged. The [security model](/concepts/security) gives the exact rule, and the [configuration](/guides/configuration) page the `crossSite` option.

### The cookie

- Named `whippet_session` (option `cookieName`), and `__Host-whippet_session` in production. Browsers accept a `__Host-` cookie only over HTTPS, for the whole site, and only from the site itself.
- `HttpOnly`, so scripts cannot read it; `SameSite=Lax`; `Path=/`; `Secure` in production; `Max-Age` is the time left.
- With the cookie store, the value is encrypted with a key derived from `secret` for sessions only. A changed byte, a wrong key or an expired session counts as no session.

## Limits

::Callout(title="A cookie session cannot be revoked" tone="warning")
  With the default cookie store, the session lives in the visitor's browser. Signing out deletes the cookie there, but a copy taken before (by malware, on a shared computer, from a leaked backup) stays valid until it expires. There is no list on the server to remove it from. Replacing `secret` without keeping the old key ends every session of every user at once, and nothing less does.

  That is why the default `maxAge` is 8 hours, why `rolling` is off by default, and why `requireRole` always loads the current role. For an admin area, use `sqliteSessionStore`.

- `session.set()` throws when the cookie would be larger than 4 KB, rather than letting the browser drop it silently. Store less, or use `sqliteSessionStore`.
- `memorySessionStore()` loses every session on restart and is not shared between processes.
