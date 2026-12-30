# 0245: Testing sign-in against an in-process fake provider

**Status:** accepted, 2026-12-30. Part of [0240](0240-oauth-package.md).

`packages/whippet-lang-oauth/test/fake-provider.ts` serves a provider with `Bun.serve({ port: 0 })` on `localhost`:
discovery, an authorization step (the test "approves" the URL the start route redirected to, and the fake checks
`response_type`, `client_id`, the S256 challenge and `state`), a token endpoint that checks client authentication
(Basic or form), the exact `redirect_uri`, the PKCE verifier and single-use codes, userinfo, GitHub's `/user` and
`/user/emails`, and a JWKS with a key generated per run (RS256, PS256, ES256 or EdDSA). Tests drive the real plugins
(`whippet()` with sessions, then `oauth()`) through `app.handle()` with a small cookie jar, so the network path,
discovery, JWKS fetches and signature checks are all real.

Covered: complete GitHub and OpenID Connect sign-ins (Basic and form client auth, RS256 and ES256), `returnTo`
handling, a new session id on every sign-in, key rotation, cookie flags, and failures for a changed or missing
`state`, a changed or expired sign-in cookie, a cookie from another provider, a replayed callback (cookie gone; with
the cookie restored, the code is refused), a code for another PKCE challenge or redirect URI, provider errors, a
wrong or missing `iss`, a non-bearer token, a userinfo `sub` mismatch, and each ID token check (issuer, audience,
`azp`, expiry, `iat`, `nbf`, nonce, `sub`, `alg: none`, HS256, unknown `kid`, `crit`, a foreign signing key, a
payload changed after signing). Line coverage of `src/` is 100%.
