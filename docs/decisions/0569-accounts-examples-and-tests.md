# 0569: Accounts in the examples, the template and the tests

**Status:** accepted, 2026-12-30.

- **`examples/site`** signs in through `accounts` (`app/accounts.ts`): the demo users in a seeded memory store,
  `/login` and `/logout` kept as moved routes, `afterSignIn: "/users/me"`. Its `login.whip` and hand-written sign-in
  routes are gone; `app/server.ts` stays as the place for the site's own routes. `examples/dropin` gets the same
  accounts through the shared config, and `same-pages.test.ts` still compares both apps byte for byte.
  `Session.userId` is now a string. `/api/whoami` shows Bearer tokens.
- **create-whippet `app`** uses `sqliteAccountStore`, with `/signup` and `/login` as the ready pages.
- **Tests:** `packages/whippet/test/accounts/` (flows, security invariants, authorization) and
  `examples/site/test/accounts.e2e.ts` (sign-up, confirmation from the outbox, remember me, reset, API token, sign
  out everywhere; with and without JavaScript; axe).
- **Guides:** Accounts, Custom auth handlers, Authorization, API tokens.

## Follow-ups

- Add `./examples/site/test/accounts.e2e.ts` to the root `e2e` script (a shared file, left to the lead).
- A `dataAccountStore` over `defineModel` (0561), passkeys (0564), translated pages, and telling the old address
  about an address change.
