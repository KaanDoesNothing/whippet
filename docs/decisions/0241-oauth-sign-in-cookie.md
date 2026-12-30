# 0241: The sign-in cookie: state, PKCE verifier and nonce

**Status:** accepted, 2026-12-30. Part of [0240](0240-oauth-package.md).

## Decision

The start route makes three random values of 32 bytes (base64url, 43 characters): `state`, the PKCE
`code_verifier` and the OpenID Connect `nonce`. The provider gets `state`, the S256 challenge of the verifier
(RFC 7636) and, for OpenID Connect, the nonce. The server keeps them, with the provider id, `returnTo` and an
expiry 10 minutes ahead, in one cookie:

- value `v1.` + base64url(12-byte IV, AES-256-GCM ciphertext and tag) of the JSON, with the additional data
  `whippet-lang-oauth state cookie v1`, like the session cookie (0101);
- name `whippet_oauth`, or `__Host-whippet_oauth` with `Secure` when `redirectBase` is `https:`;
- `HttpOnly`, `Path=/`, `Max-Age=600`, and **`SameSite=Lax`**: the provider sends the browser back with a
  top-level cross-site GET, which `Lax` allows and `Strict` would not.

The callback removes the cookie **before** any check, so it is single use whatever the outcome, then requires: the
cookie opens and has not expired, its provider is the one in the path, and the `state` parameter equals the stored
one (compared without early exit). Only then is a provider `error` reported or the `code` exchanged.

## Keys

The cookie key is derived with HKDF-SHA-256 from the app's `secret` (string or list, newest first, at least 32
bytes each, as `whippet({ secret })` requires) with salt `whippet-lang-oauth/keys` and info
`whippet-lang-oauth state v1`. The first key encrypts, every key decrypts, so rotation works as in 0100.

The reserved `csrf` purpose of `whippet-lang`'s keyring (0100) is **not** used: it is meant for CSRF tokens of the
core, and `server/keys.ts` is not a public export. A label of its own keeps the two apart without adding an export
to `whippet-lang`; the cost is a few lines that repeat the HKDF call and the length check.

## Limits

- One sign-in per browser at a time: a second start (another tab) replaces the cookie, and the first callback then
  fails with `state_missing`. A cookie per `state` would lift this, at the cost of cookies piling up for abandoned
  sign-ins; not worth it yet.
- Browsers that block all cookies cannot sign in, as with sessions.
