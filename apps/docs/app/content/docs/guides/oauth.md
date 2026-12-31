---
title: Sign in with GitHub or Google
description: "whippet-lang-oauth: GitHub, Google and OpenID Connect sign-in with PKCE, state and ID token checks."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

::Callout(title="An experiment" tone="warning")
  Whippet is an experiment, and `whippet-lang-oauth` is an optional package next to it. Neither is published. Its flows are tested against a fake provider, not yet against GitHub and Google themselves.

`whippet-lang-oauth` adds "Sign in with GitHub", "Sign in with Google" and any other OpenID Connect provider to a Whippet app. It does the redirects, the checks and the token exchange, then gives you the verified profile and the request's session. You decide who that is in your app and call `session.set()`, exactly as in [a password sign-in](/guides/sessions).

`oauth()` is an Elysia plugin. Use it in `app/server.ts`, so it comes after the Whippet plugin and its routes receive the session. Sessions must be on in the config (`session: {}` is enough).

::Snippet(file="framework/oauth/server.ts")

## How it works

### Register your app with the provider

Each provider sends the visitor back to one fixed callback URL, which you register when you create the app. It is your public origin, then `/auth/`, the provider's id and `/callback`. The provider compares it character by character, so register it exactly:

| Provider | Where | Callback URL to register |
| --- | --- | --- |
| GitHub | Settings, Developer settings, OAuth Apps | `https://example.com/auth/github/callback` |
| Google | Google Cloud console, APIs and Services, Credentials, OAuth client ID (Web application) | `https://example.com/auth/google/callback` |

Keep the client secrets in environment variables, never in the repository. For development, register a second app with `http://localhost:3000` as its origin: plain `http` is accepted for `localhost` only.

### Add the routes

- `redirectBase` is your public origin. Callback URLs are built from it, never from the request's `Host` header, which a client controls.
- `secret` is the same secret as the config's. A key for sign-ins is derived from it under its own label, so it never opens a session cookie.
- Accounts are found by provider and the provider's id. An email address can change owner, so never use it alone to find an account, and use it at all only when `profile.emailVerified` is true.

The sign-in page only needs links. `returnTo` says where to go afterwards; it must be a path on your site, anything else is ignored:

::Sample(name="framework/app/pages/login")

### What onSignIn receives

| Field | What it is |
| --- | --- |
| `provider` | The provider's id: `"github"`, `"google"`, or the id you gave `oidc()` |
| `profile` | `id`, `email`, `emailVerified`, `name`, `avatarUrl`, and `raw` with everything the provider said |
| `tokens` | The access token, and the refresh and ID tokens when there are any. Most apps need none of them after the profile is read. |
| `session` | The request's session. `session.set()` starts a new session under a new id, which prevents session fixation. |
| `returnTo` | Where the visitor asked to go, or `redirectTo` (default `/`) |

Return a path to go somewhere else, or nothing to go to `returnTo`. To turn a visitor away (an account that is not on your list, say), do not call `session.set()`, and return `"/login?denied=1"` or throw `redirect()`.

### When sign-in fails

The visitor sees a short page, "Sign-in did not complete", with a reference such as `Hk3x9_Qa`, and no details. With `errorPath: "/login"` they are sent to `/login?error=Hk3x9_Qa` instead, so your own page can say it. The same reference goes to the log with a fixed reason:

::Snippet(file="framework/oauth/log.txt")

Reasons include `state_missing` (no sign-in cookie: another browser, or it expired), `state_mismatch`, `provider_error:access_denied` (the visitor said no), `token_failed:...`, and `id_token_...` for each ID token check. They never contain a code, a token or the provider's response. Pass `onError` to send them elsewhere; it also gets the underlying error, for example when `onSignIn` threw.

### Providers

| Function | Default scopes | Notes |
| --- | --- | --- |
| `github({ clientId, clientSecret })` | `read:user user:email` | `email` is the primary address, and only when GitHub has verified it. `baseUrl` and `apiUrl` point it at GitHub Enterprise Server. |
| `google({ clientId, clientSecret })` | `openid email profile` | `hostedDomain: "example.com"` accepts only that Google Workspace domain, checked in the ID token, not just asked for. |
| `oidc({ id, issuer, clientId, clientSecret })` | `openid email profile` | Any OpenID Connect provider (Keycloak, Auth0, Okta, Microsoft Entra ID). Its endpoints are read from `issuer` + `/.well-known/openid-configuration` on first use, and that document must name the same issuer. |

Every provider also takes `scopes` and `authorizationParams`, such as `{ prompt: "select_account" }`. Extra parameters can never replace `state`, the PKCE challenge, the nonce or the redirect URI.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `providers` | (required) | The providers, each with a different id |
| `secret` | (required) | The app's secret, or a list of keys with the newest first, as in the config |
| `redirectBase` | (required) | Your public origin, such as `https://example.com` |
| `onSignIn` | (required) | Signs the visitor in; see above |
| `prefix` | `/auth` | Where the routes live, such as `/auth/github` and `/auth/github/callback` |
| `redirectTo` | `/` | Where to go after sign-in when nothing else says |
| `errorPath` | none: a generic page | A page of yours for failures; the reference is added as `?error=` |
| `onError` | one `console.error` line | Receives each failure's reference, provider, reason and cause |

## Security

### What is checked for you

- **PKCE with S256.** A random verifier is kept on your server's side; the provider only sees its hash. A stolen code is useless without it.
- **State, bound to the browser.** A random `state` goes to the provider and, with the verifier and nonce, into a short-lived encrypted cookie. The callback must bring the same `state` back to the same browser within 10 minutes. The cookie is removed at the first callback, so a callback cannot be replayed. This stops another site from signing your visitor in to the attacker's account.
- **The ID token** (Google and other OpenID Connect providers) is verified before `onSignIn` runs: its signature against the provider's published keys, the issuer, that it was issued to your client, its expiry and the `nonce` from the sign-in cookie. Unsigned and HMAC tokens are refused.
- **The issuer of the response**, when the provider names it (Google does), must be the one you configured, and each provider has its own callback URL. Together they stop one provider's answer from being used at another.
- **The exact redirect URI** is sent with both the authorization and the token request.
- **No tokens in URLs or logs.** The code is exchanged over a direct server request, and both routes answer with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

The sign-in cookie is named `whippet_oauth`, or `__Host-whippet_oauth` when `redirectBase` uses HTTPS. It is `HttpOnly` and `SameSite=Lax`: the provider sends the visitor back with a top-level GET, which `Lax` allows. That GET is not refused by the [cross-site check](/concepts/security), which covers only methods that change state.

## Limits

- One sign-in can be in progress per browser. Starting a second one, in another tab, replaces the first, which then fails with "Sign-in did not complete".
- Plain `http` callback URLs are accepted for `localhost` only.
- The flows are tested against a fake provider, not yet against GitHub and Google themselves.
