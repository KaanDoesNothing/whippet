---
title: Custom auth handlers
description: "Hooks around each accounts step, replaceable handlers such as signIn and sendResetEmail, and defineAuthProvider for magic links, one-time codes, SMS or SSO."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Every step of the [accounts system](/guides/accounts) can be extended or replaced without forking it. Hooks run around a step, handlers replace one built-in piece, and providers add a way to sign in. Whatever they do, the protections stay on.

::Snippet(file="framework/accounts-handlers.ts")

## How it works

### Hooks

| Hook | Receives | May answer |
| --- | --- | --- |
| `beforeSignUp` | name, email, password | changed input, field errors, a refusal |
| `afterSignUp` | the user | a redirect |
| `beforeSignIn` | email, password, remember | changed input, field errors, a refusal |
| `afterSignIn` | the user and the method (`"password"`, a provider id) | a redirect |
| `afterSignOut` | the user, and whether it was everywhere | a redirect |
| `beforePasswordReset` | the email | changed input, field errors, a refusal |
| `afterPasswordReset` | the user | a redirect |
| `afterEmailVerified` | the user | a redirect |
| `onFailedSignIn` | the email and the method | nothing |

A `before*` hook answers `{ input }` to go on with changed values, `{ errors: { field: "message" } }` or `fail({ ... })` to show messages beside fields, or `{ refuse: "message" }` to stop with one message for the form. An `after*` hook answers `{ redirect: "/path" }`; a redirect to another site is ignored. Every hook also receives `{ request, ctx }`.

### Handlers

| Handler | Replaces |
| --- | --- |
| `findUser({ email })` | finding a user by address |
| `createUser(newUser)` | creating one; `null` when the address is taken |
| `verifyPassword({ user, password })` | checking a password |
| `hashPassword({ password })` | hashing a new one |
| `signIn({ email, password })` | the whole credential check: the user or `null` |
| `sendResetEmail({ user, link })` | sending the reset link |
| `sendVerificationEmail({ user, email, link })` | sending a confirmation link |
| `sendMagicLink({ user, link })` | sending a sign-in link |
| `sendSignInCode({ user, code })` | sending a one-time code |

Each receives its input and an event with `defaults`, the built-in handlers, so a replacement can fall back to them.

### Providers

`defineAuthProvider({ id, label, fields, signIn })` adds a form to the sign-in page that posts to `<signIn path>/<id>`. `signIn` answers who the visitor is (`{ user }`), a notice (`{ notice, redirect }`), field errors, or `null` for a failure. The second argument holds the tools of the built-in providers: hashed single-use tokens and codes, the handlers, links to the accounts pages, and `later()` to send after the response.

::Snippet(file="framework/accounts-provider.ts")

`magicLink()` and `emailCode()` are built this way. A sign-in link opens a page with one button, so a mail scanner that follows links does not use it up. Five wrong codes throw the code away.

OAuth signs in through the same path with `oauthSignIn()` as the `onSignIn` of [whippet-lang-oauth](/guides/oauth): it finds the account linked to the provider account, else one with the same verified address, else creates one.

## Options

Three keys of `accounts` in `whippet.config.ts`; the tables above list what each one takes.

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `hooks` | `AccountsHooks`: a function per hook | none | `{ afterSignIn: () => ({ redirect: "/welcome" }) }` |
| `handlers` | `Partial<AccountsHandlers>`: a function per handler | the built-in handlers | `{ sendResetEmail: ({ user, link }) => queueReset(user, link) }` |
| `providers` | `AuthProvider[]` | passwords only | `[magicLink(), emailCode()]` |

## Security

Handlers cannot turn these off, and the accounts tests check each one with a handler that tries:

- The session id is renewed on every sign-in, and bound to the stored user and its version: a handler that returns a user that is not in the store signs nobody in.
- A failure takes as long as a password check, even when a handler answers without one, and shows "Wrong email or password." even when a handler throws or a provider fails.
- Rate limits apply before any handler or provider runs.
- Tokens are hashed, used once, expire within their ceilings, and are compared in constant time.
- Accounts posts refuse other sites whatever `crossSite` says.

## Limits

- A provider's notice is one of a fixed list of codes, so a link cannot make a page say something else.
- Passkeys need CBOR and COSE key parsing that Whippet does not ship yet; write them as a provider with a WebAuthn library.
