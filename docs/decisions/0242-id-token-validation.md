# 0242: ID token validation with WebCrypto, without a JOSE library

**Status:** accepted, 2026-12-30. Part of [0240](0240-oauth-package.md).

## Decision

`src/jwt.ts` verifies compact JWS ID tokens itself, with `crypto.subtle`, instead of depending on `jose`. The task
is narrow (verify only; JWKS keys only; a fixed list of algorithms), WebCrypto in Bun covers every algorithm
needed, and 0006 keeps sign-in free of third-party dependencies.

Accepted algorithms: RS256/384/512, PS256/384/512, ES256/384 and EdDSA (Ed25519). `none`, HMAC (whose key would be
the client secret) and anything else are refused before a key is looked at; so is a `crit` header. Keys come from
the issuer's `jwks_uri`, filtered by `kid` (when the token has one), `kty`, `crv`, `use` and `alg`; only the public
members (`kty n e crv x y`) are imported, as verify-only, non-extractable keys. ECDSA signatures in JWS are raw
`r || s`, which is what WebCrypto expects.

Claims (OpenID Connect Core 3.1.3.7): `iss` equals the discovered issuer exactly (plus `accounts.google.com` for
Google, which documents both forms); `aud` contains the client id; with several audiences, or any `azp`, `azp` must
equal the client id; `exp`, `iat` and `nbf` with 60 seconds of clock skew; `nonce` equals the one in the sign-in
cookie; `sub` is a non-empty string. `at_hash` is not checked: in the code flow the token comes straight from the
token endpoint over TLS, where Core makes it optional.

## JWKS cache

Per provider, keys are fetched on first use and again after an hour. An unknown `kid` refetches at once, but at most
once a minute, so a key rotation at the provider is picked up within a minute and tokens with made-up `kid`s cannot
make the server hammer the provider.

## Userinfo

When the issuer has a userinfo endpoint (and `userinfo: false` is not set), it is called with the access token and
its `sub` must equal the ID token's (Core 5.3.2). The signed claims win over userinfo's on conflicts.
