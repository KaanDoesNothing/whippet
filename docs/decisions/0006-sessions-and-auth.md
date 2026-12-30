# 0006: Built-in sessions, cookies and auth helpers

**Status:** proposed, 2026-12-30. Part of the framework scope in [0004](0004-full-framework-scope.md). Needs review.

## Request

Make sign-in and sessions easy, as Nuxt does (`nuxt-auth-utils`: `useUserSession`, `setUserSession`,
`requireUserSession`). Today the admin example writes its own token table, hashing and cookie handling in
`auth.ts`. That code is correct, but every app would have to repeat it.

## Proposal

### Configuration

```ts
whippet({
  secret: Bun.env.WHIPPET_SECRET!,
  session: {
    store: "cookie",            // or sqliteStore(db), memoryStore() for tests, or a custom { get, set, delete }
    maxAge: "8h",
    rolling: true,              // extends the expiry on activity
  },
})
```

The session type comes from augmenting an interface, in the same way as `Context`:

```ts
declare module "whippet-lang" {
  interface Session { userId: number; role: "admin" | "staff" }
}
```

### Two stores, one API

| Store | Where the data lives | Revoke a session at once | Best for |
|---|---|---|---|
| `cookie` (default) | **Encrypted** cookie (AES-256-GCM), at most about 4 KB | No: it lives until it expires | Small apps, no database |
| `sqliteStore`, custom | Server; the cookie holds only a random id, stored hashed | Yes, and sign out everywhere | Apps with roles or admin areas |

Unlike snapshots, cookie sessions are encrypted, because they hold identity data.

### API

Available as `ctx.session` in routes, `guard`, `@route` (0004) and actions:

```ts
await session.set({ userId: user.id, role: user.role }); // creates a new id on sign-in (prevents session fixation)
session.data;                                            // Session | null, typed
await session.clear();                                   // sign out
await session.regenerate();                              // new id, same data; use after a role change
```

`whippet-lang/auth` adds small helpers on top, used as guards:

```pug
@server
  guard requireSession(ctx)                  // redirects to config.auth.loginPath (default /login)
  guard requireRole(ctx, "admin")            // reads the current role, not the copy in the session
```

Also: `hashPassword` and `verifyPassword` wrap `Bun.password` and verify against a dummy hash for unknown
users, as `auth.ts` already does. There is a `rateLimit` hook for sign-in. OAuth providers are an optional
add-on later, not part of the core.

### Secure defaults

- The cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` with a `__Host-` prefix in production.
- Keys are derived from `secret` with HKDF and a separate label each for snapshots, sessions and CSRF, so one
  purpose's key never signs another's data. Key rotation uses the brief's array of secrets.
- `identity` defaults to the session id, so snapshots are tied to the session that created them, with no
  configuration. The brief's `identity` option still overrides it.
- The `Origin` and `Sec-Fetch-Site` check the brief requires for actions also covers every non-GET route that
  uses the session, which protects plain form posts such as `/login` from cross-site requests.
- The admin checklist requires that losing a session or role takes effect on the very next action. That holds
  with a server store. With the cookie store, `requireRole` must load the user from the database every time,
  and the docs must say so plainly. This follows the brief's existing rule that a valid snapshot can be replayed.

### The admin example

The brief's `auth.ts` stays as it is: it is the acceptance test, and it shows that hand-written auth works.
A second, shorter variant built on `sqliteStore` goes into the cookbook, so the two can be compared.

## Milestone

Part of the framework core, milestone 3 in 0004. It needs the HMAC and key code from the live-state work, so
that code moves into milestone 3 too.

## Questions for review

1. Should the default store be the encrypted cookie (no setup) or `sqliteStore` (revocable, safer for admin areas)?
2. Should OAuth sign-in (GitHub, Google, ...) be a first-party add-on, and in which milestone?
3. Should `requireSession` and `requireRole` be built in, or only shown as recipes, as `auth.ts` does today?
