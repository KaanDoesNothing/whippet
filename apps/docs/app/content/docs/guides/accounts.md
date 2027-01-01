---
title: Accounts
description: "accounts in whippet.config.ts: sign-up, sign-in, password reset, email confirmation, remember me, settings and API tokens, with ready pages that work without JavaScript."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

`accounts` turns on a complete account system: sign-up, sign-in and sign-out, password reset, email confirmation, remember me, account settings (change the address or the password, sign out everywhere, delete the account) and personal API tokens. Each step has a ready page: a plain form that works without JavaScript, built on the UI kit's colors. Replace any page with your own file, move or turn off any route, and hook into or replace any step.

::Snippet(file="framework/config-accounts.ts")

The example site signs its visitors in this way, at `/login` and `/logout`:

::Snippet(file="examples/site/app/accounts.ts")

## How it works

The pages live under `/auth` unless you move them:

| Route | Default path | What it does |
| --- | --- | --- |
| `signIn` | `/auth/sign-in` | The sign-in form, and the forms of extra providers. |
| `signUp` | `/auth/sign-up` | Creates an account and sends a confirmation link. |
| `signOut` | `/auth/sign-out` | A post that ends the session and forgets the device. |
| `forgotPassword` | `/auth/forgot-password` | Emails a link to choose a new password. |
| `resetPassword` | `/auth/reset-password` | The page that link opens. |
| `verifyEmail` | `/auth/verify-email` | Confirms an address from its emailed link. |
| `settings` | `/auth/settings` | Address, password, API tokens, sign out everywhere, delete. |
| `magicLink` and `code` | `/auth/magic-link`, `/auth/code` | Pages of the built-in providers. |

Every form posts to its page's path and answers with a redirect. A refused post comes back with a message beside each field and what was typed (never a password), through the same one-minute cookie as [forms](/guides/forms).

`signIn` becomes the default of `auth.loginPath`, so `requireSession(ctx)` and `requireUser(ctx)` send signed-out visitors there.

### Reading the user

`currentUser(ctx)` is the signed-in user or `null`; `requireUser(ctx)` is the user or a redirect to the sign-in page. The plugin loads the user once per request, before the page runs, so both are synchronous. In a template, leave out `ctx`:

::Snippet(file="framework/app/components/PostActions.whip")

Session data holds `userId` and a version number. When the user signs out everywhere or changes their password, the version goes up and every other session ends on its next request, with cookie sessions too.

### Stores

`sqliteAccountStore(db)` keeps users and tokens in a SQLite file; `postgresAccountStore(db)` in Postgres, through the app's `defineData({ url: "postgres://..." })` object, so every machine shares them. Both create the tables `whippet_users` and `whippet_tokens` on first use (they belong to the framework, so there is no migration file), with a unique index on the address. With sessions in the same database, signing out everywhere ends every session on every machine at once:

::Snippet(file="framework/config-postgres-accounts.ts")

Any object with the methods of `AccountStore` is a store too; each may return a promise.

### Replacing a page

A page of your app at the same path wins: `app/pages/auth/sign-in.whip`, or `app/pages/login.whip` after `routes: { signIn: "/login" }`. Its form posts to the same path. `accountsPage(ctx)` gives it the routes, providers and settings the built-in page uses, and `accountForms.signIn.submitted()` its messages.

### Remember me

The box on the sign-in page sets a second cookie, `whippet_remember`, valid for `remember.maxAge` (30 days). When the session has ended, the next request starts a new one from it and gives the device a new secret. A secret used twice means the cookie was copied: every session of the account ends. Signing out forgets the device; signing out everywhere forgets them all.

### Testing

Emails go out after the response, so a test waits for them with `accountsSettled()` before reading the outbox:

::Snippet(file="framework/accounts-test.ts")

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `store` | `AccountStore` | in memory; required in production | `sqliteAccountStore(db)`, `postgresAccountStore(db)` |
| `routes` | path or `false` per route | under `/auth` | `{ signIn: "/login", signUp: false }` |
| `redirects` | `afterSignIn`, `afterSignUp`, `afterSignOut` | `"/"` | `{ afterSignIn: "/dashboard" }` |
| `verifyEmail` | `"optional"`, `"required"`, `false` | `"optional"` | `"required"` |
| `minPasswordLength` | number, 8 to 128 | `8` | `12` |
| `remember` | `{ maxAge }` or `false` | `"30d"`, at most `"400d"` | `{ maxAge: "14d" }` |
| `apiTokens` | `{ maxAge, scopes }` or `false` | `"90d"`, no scopes | `{ scopes: ["posts:read"] }` |
| `tokens` | `reset`, `verify`, `magicLink`, `code` | `1h`, `2d`, `15m`, `10m` | `{ reset: "30m" }` |
| `rateLimit` | `{ window, max }` | 10 in `"15m"` | `{ max: 5 }` |
| `session` | `(user) => fields` | none | `(user) => ({ name: user.name })` |
| `providers` | `AuthProvider[]` | none | `[magicLink(), emailCode()]` |
| `hooks`, `handlers` | see [Custom auth handlers](/guides/custom-auth-handlers) | built in | |
| `emails` | your components for `reset`, `verify`, `magicLink`, `code` | built in | `{ reset: ResetEmail }` |
| `passwords` | boolean | `true` | `false` for link or code only |

`accounts` needs `session`, and `email` unless you replace the handlers that send. In production it also needs `store` and `site.url`.

## Security

- **Sessions:** every sign-in starts a session under a new id, so a planted session id is worthless.
- **Passwords:** argon2id through `Bun.password`. A failed sign-in takes as long as a password check, whether the account exists or not, and shows one message: "Wrong email or password."
- **Links and codes:** 32 random bytes (six digits for codes), stored only as a SHA-256 hash (an HMAC under your secret for codes), compared in constant time, used once, and expiring. Lifetimes have ceilings no option lifts.
- **Unknown addresses:** "forgot password", magic links and codes answer the same, as fast, whether the address exists; emails go out after the response.
- **Rate limits:** per address (`max`, 10 in 15 minutes by default) and per client (five times `max`), before any handler runs. `max` is 1 to 100; the limits cannot be turned off.
- **Cross-site posts:** every accounts form refuses other sites, even with `crossSite: false`. Signing out is a post, so a link cannot sign anyone out.
- **Links in emails** use `site.url`, never the request's `Host` header, in production.
- **Custom stores** must never reuse an id: a session names its user by id. Use UUIDs, or integer keys that never go back (SQLite `AUTOINCREMENT`), and keep `createdAt` as it was set. Sessions also carry the account's `createdAt` and end when it differs, so a leftover session of a deleted account cannot open a later one under the same id.

::Callout(title="Memory store" tone="warning")
  `memoryAccountStore()` loses every account on restart and is not shared between processes. Use it for tests and examples; production refuses to start without a `store`.

## Limits

- The ready pages are in English and are served once, not per locale.
- Counters of the rate limits live in each process.
- Changing the address takes effect when the new address confirms; the old address is not told.
- Passkeys (WebAuthn) are not built in; see [Custom auth handlers](/guides/custom-auth-handlers) for adding a provider.
