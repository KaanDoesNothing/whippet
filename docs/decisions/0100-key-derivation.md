# 0100: Keys derived per purpose with HKDF

**Status:** accepted, 2026-12-30. Implements the key part of [0006](0006-sessions-and-auth.md).

## Decision

`src/server/keys.ts` never uses `secret` directly. Each configured key is imported as HKDF material and turned into
one key per purpose with HKDF-SHA-256:

- salt: the fixed bytes `whippet-lang/keys` (the secrets already have full entropy; the salt only separates Whippet
  from other users of the same secret);
- info: `whippet-lang <purpose> v1`, with purpose `snapshot`, `session` or `csrf`;
- result: a non-extractable HMAC-SHA-256 key (`hmacKeys`) or AES-256-GCM key (`aesKeys`).

A `Keyring` holds `primary` (the first secret) and `all` (every secret, primary first). The primary key signs and
encrypts; every key verifies and decrypts. This is the brief's rotation: put the new key first, keep the old one
until everything made with it has expired, then remove it.

`sign(keys, data)` returns the HMAC tag as base64url. `verify(keys, data, tag)` checks the tag's shape and then
calls `crypto.subtle.verify` for each key. WebCrypto's verify compares in constant time; tags are never compared
with `===`. A test spies on `crypto.subtle.verify` to keep it that way.

`checkSecret` moved here from `elysia.ts` unchanged (same messages), since keys are where it matters.

## Why

Without separate labels, a value signed for one purpose (a snapshot) could be presented as another (a session or a
CSRF token). HKDF is in WebCrypto, so no dependency is needed. The `v1` in the label lets a future change of
derivation coexist with this one during a rotation.
