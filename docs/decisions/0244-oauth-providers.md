# 0244: GitHub, Google and generic OpenID Connect providers

**Status:** accepted, 2026-12-30. Part of [0240](0240-oauth-package.md). Checked against GitHub's "Authorizing OAuth
apps" and REST docs, Google's OpenID Connect docs and its live discovery document, on 2026-12-30.

## GitHub

GitHub is OAuth 2.0 without OpenID Connect. `github()` uses `https://github.com/login/oauth/authorize` and
`/login/oauth/access_token` (`baseUrl` and `apiUrl` for GitHub Enterprise Server), sends PKCE (GitHub supports S256
only and strongly recommends it), sends the client secret in the form body with `Accept: application/json`, and
treats a `200` with an `error` field as a failure. GitHub sends no `iss` parameter, so one arriving at the callback is
refused. The profile comes from `GET /user`; the email from `GET /user/emails`, taking the **primary, verified**
address only, so `emailVerified` is true exactly when there is an address. Without the `user:email` scope there is
no address, and the public `email` of `/user` is never used. API requests send `X-GitHub-Api-Version: 2026-03-10`,
the version GitHub's docs show today, and a `User-Agent`. Default scopes: `read:user user:email`.

## OpenID Connect

`oidc({ id, issuer, clientId, clientSecret })` reads `<issuer>/.well-known/openid-configuration` on first use (and
again after a failure) and requires: `issuer` equal to the configured one, S256 in `code_challenge_methods_supported`
when that list is present, `client_secret_basic` or `client_secret_post` among the token endpoint auth methods
(Basic preferred, and the default when the list is absent; credentials form-encoded before base64, as RFC 6749
2.3.1 says), and secure endpoints. When the metadata says `authorization_response_iss_parameter_supported`, the
callback must carry `iss` equal to the issuer (RFC 9207); an `iss` that differs is refused whatever the metadata
says. Together with one redirect URI per provider and the provider id in the sign-in cookie, this is the mix-up
defence RFC 9700 section 4.4 asks for. Default scopes `openid email profile`; `openid` is required.

## Google

`google()` is `oidc()` with id `google`, issuer `https://accounts.google.com`, and `accounts.google.com` also
accepted in `iss`, as Google documents. `hostedDomain` adds `hd` to the authorization request and requires the ID
token's `hd` claim to equal it, since the request parameter only preselects an account. An `issuer` override exists
for tests only.

## Options common to all

`scopes`, and `authorizationParams` for extras such as `prompt`. `authorizationParams` cannot set `response_type`,
`client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method` or `nonce`; trying throws
at startup. Provider ids are lower-case letters, digits, `-` and `_`, and must be unique.

## Not done

Refresh tokens are passed to `onSignIn` but not managed. `private_key_jwt`, DPoP, PAR and the implicit or hybrid
flows are not supported: the code flow with PKCE and a client secret is what GitHub and Google offer a server app,
and RFC 9700 recommends nothing weaker. A non-bearer `token_type` is refused.
