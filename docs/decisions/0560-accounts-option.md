# 0560: The `accounts` option and `whippet-lang/accounts`

**Status:** accepted, 2026-12-30. Implements item 2 of [0017](0017-full-stack-framework.md) and its addition
"custom handlers in the accounts system".

```ts
accounts: { store: sqliteAccountStore(db), routes: { signIn: "/login" }, providers: [magicLink()] }
```

- **One config key**, `accounts: true | { ... }`, on the plugin options, so `examples/site` (`createApp`) and
  `examples/dropin` (`app.use(whippet(...))`) get the same accounts from the same object (0004, 0114).
- **Entry point** `whippet-lang/accounts`: `currentUser`, `requireUser`, the stores, `defineAuthProvider`,
  `magicLink`, `emailCode`, `oauthSignIn`, `defineGate`, `definePolicy`, `can`, `authorize`, `accountsSettled` and
  the types. `whippet-lang/auth` keeps its low-level helpers (`hashPassword`, `rateLimit`, `requireSession`), which
  the accounts system uses.
- **Startup checks** in the one error format: accounts need `session`; `email` unless the sending handlers are
  replaced; in production a `store` (a memory store would lose every account) and `site.url` (links in emails must
  not come from the `Host` header). Lifetimes, password length and rate limits have bounds (0568).
- `auth.loginPath` defaults to the sign-in route, so `requireSession` and `requireUser` agree.
- `elysia.ts` calls three functions of `accounts/plugin.ts` (setup, attach per request, routes), so the plugin file
  only grows by the wiring.
