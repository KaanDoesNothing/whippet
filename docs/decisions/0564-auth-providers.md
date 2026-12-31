# 0564: Sign-in providers and OAuth

**Status:** accepted, 2026-12-30.

- **`defineAuthProvider({ id, label, fields, signIn })`.** Its form posts to `<signIn route>/<id>`. `signIn` answers
  `{ user }`, `{ notice, redirect }`, `{ errors }` or `null`. Everything after "who is this" (the session, remember
  me, `afterSignIn`, the generic message, rate limits) belongs to the accounts system, so a provider cannot skip it.
- **Tools** for providers: `issueToken` and `consumeToken`, `storeCode` and `consumeCode`, `dropTokens`, the bound
  handlers, `link` and `path` to the accounts routes, `failed(key, max)` and `later(fn)` for work after the response.
- **Notices** are codes from a fixed list shown as fixed text, so a crafted URL cannot put words on the page.
- **`magicLink()`:** the emailed link opens a page with one button that posts the token, so link scanners do not use
  it up. **`emailCode()`:** a code page; five wrong codes per address drop the code. Both answer the same for unknown
  addresses and send after the response. Signing in with either confirms the address.
- **OAuth:** `oauthSignIn()` is an `onSignIn` for `whippet-lang-oauth`: a linked identity (an `identity` token keyed
  by the hash of `provider:id`), else an account with the same verified address (then linked), else a new account.
  The callback has only the request, so the runtime keeps request to context in a WeakMap.
- **Passkeys** were checked: Bun's WebCrypto verifies ES256 signatures, but WebAuthn also needs CBOR decoding of the
  attestation object and COSE keys. A CBOR decoder is more than this milestone should carry, and a library would
  need a dependency record, so passkeys are documented as a provider to write. Follow-up.
