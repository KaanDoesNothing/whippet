# 0243: Sign-in failures: a generic page, a reference, a fixed reason

**Status:** accepted, 2026-12-30. Part of [0240](0240-oauth-package.md).

## Decision

Every failure in either route (bad or missing state, the provider's `error`, a failed token request, an ID token
check, a profile request, an exception in `onSignIn`) produces:

- a reference of 6 random bytes (8 base64url characters);
- for the visitor, a `400` page "Sign-in did not complete" showing only the reference, or, with `errorPath`, a
  `303` to `errorPath` with `error=<reference>` added to its query;
- for the operator, `onError({ id, provider, reason, cause })`, by default one `console.error` line with the
  reference, provider and reason.

Reasons are fixed strings such as `state_mismatch`, `iss_mismatch`, `id_token_audience`,
`token_failed:status_400_invalid_grant` or `provider_error:access_denied`. A provider's `error` code is included
only when it matches `[\w.-]{1,64}`, otherwise `unknown`; `error_description` is never read. No reason contains a
code, a token, a response body or a URL with parameters. `cause` holds the underlying error (network failures,
`onSignIn`'s exception) for a custom `onError`; the default logger does not print it.

Both routes answer with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, because the callback URL holds
the authorization code. Tokens only travel in server-to-server requests (form bodies and `Authorization` headers)
and in the `onSignIn` argument.

Requests to providers use `redirect: "error"` and a 10-second timeout, and require `https:` URLs (or `http:` on
`localhost`, `127.0.0.1` and `[::1]`, for development and the tests). This applies to configured URLs and to every
endpoint in a discovery document.
