# 0562: Tokens, codes and remember me

**Status:** accepted, 2026-12-30.

- **Links** (reset, confirmation, address change, magic link) carry 32 random bytes as base64url. Only the SHA-256
  is stored; a lookup is by that hash, which is compared again with `timingSafeEqual`. Each is single-use (deleted
  when consumed) and its expiry is checked on every use; issuing a new reset or confirmation link deletes the older
  ones.
- **Codes** are six digits from rejection sampling. Six digits are too few for a plain hash, so the store keeps an
  HMAC-SHA-256 of the address and the code under a key derived from `secret` with HKDF. Rate limits and "five wrong
  codes drop the code" bound guessing.
- **Remember me** is a separate cookie (`whippet_remember`, `__Host-` in production, HttpOnly, SameSite=Lax) holding
  a series id and a secret. The store keeps the series hash and the secret's hash. Each use starts a session and
  rotates the secret; the previous secret stays valid for 60 seconds for requests already in flight. Any other old
  secret means the cookie was copied: every remembered device and session of the account ends (its `authVersion`
  goes up).
- **API tokens** are `whp_` plus 32 bytes (0567).
