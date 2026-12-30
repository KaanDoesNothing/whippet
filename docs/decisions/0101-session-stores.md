# 0101: Session stores, cookie format and the per-request session

**Status:** accepted, 2026-12-30. Implements [0006](0006-sessions-and-auth.md).

## Options

```ts
whippet({
  secret,
  session: { store: "cookie", maxAge: "8h", rolling: false, cookieName: "whippet_session" },
});
```

- Sessions are **opt-in**: without `session` the handle is always signed out, and `set`, `clear` and `regenerate`
  reject with "Sessions are off: pass a `session` option". Tools that only render (the docs site) set no cookies.
  `session: {}` gives the defaults of 0006.
- `store` is `"cookie"` (default), `sqliteStore(db)`, `memoryStore()` or a custom store. The two functions are
  exported from a new entry, `whippet-lang/session`.
- `maxAge` is whole seconds (like a cookie's `Max-Age` and Elysia's cookie option) or `"<n>s|m|h|d|w"`. Default
  `"8h"`. Invalid values throw at startup.
- `rolling` defaults to **false**. With the cookie store, a rolling session that keeps being used lives forever and
  cannot be revoked, so the 8-hour default is only a bound if it does not move. When on, the session is renewed
  at most once a minute, so busy pages do not rewrite the cookie on every request.

## Cookie

Named `whippet_session` (option `cookieName`), and `__Host-whippet_session` in production. Flags: `HttpOnly`,
`SameSite=Lax`, `Path=/`, plus `Secure` in production; `Max-Age` is the time left. Removal writes the same flags
with `Max-Age=0`. Elysia's `remove()` is not used, because a `__Host-` cookie removed without `Secure` is ignored by
browsers. "Production" is the plugin's `production` option.

## Cookie store format

`v1.` + base64url(12-byte random IV, then the AES-256-GCM ciphertext and tag) of
`{"i": id, "d": data, "e": expiresAt}`, with the additional data `whippet-lang session cookie v1` and the HKDF
`session` key (0100). Any failure (wrong key, changed byte, bad shape, expired) counts as no session, and the
cookie is removed. A cookie opened with a non-primary key is sealed again with the primary key on that request,
so old keys can be retired. If `name=value` would exceed 4096 bytes, `session.set()` throws a message naming the
size and suggesting ids only or `sqliteStore`, instead of letting the browser drop the cookie silently.

## Server stores

The cookie holds 32 random bytes (base64url). The store key is the SHA-256 of that token (base64url), so the
database never holds a usable token. A custom store is `{ get(id), set(id, { data, expiresAt }), delete(id) }`,
synchronous or async; the handle checks `expiresAt` again, so a store that returns stale rows cannot extend a
session. `sqliteStore(db, { table })` creates `whippet_sessions (id, data, expires_at)` with an index on
`expires_at`, never returns expired rows, deletes them at most once a minute on writes, and has `cleanup()`.
`memoryStore()` does the same with a `Map`, copying on read and write.

## The handle

`session.id` is a **public** id: the token's hash for server stores, and a random 16-byte id inside the encrypted
payload for the cookie store. It is never the cookie value, because it ends up in readable snapshots (0103).
`set(data)` always creates a new id (a server store deletes the previous row), which prevents session fixation.
`regenerate()` moves the same data to a new id and keeps the expiry, so it cannot be used to extend a session.
`clear()` deletes the session and removes the cookie. `set` round-trips data through JSON, so what the request sees
is exactly what any store returns later.

## Where it is available

`session` in every Elysia route (from the plugin's `resolve`), `session` in the argument of the `context` option
(so `context` can load the user), and `ctx.session` on the resolved context (0103). The logic in
`src/session/handle.ts` does not depend on Elysia; the plugin passes a small cookie reader and writer over
Elysia's cookie jar. Elysia also emits jar writes on responses returned from `onError`: a `redirect()` thrown after
`session.set()` carries the cookie (tested).
