# 0240: `whippet-lang-oauth`, an Elysia plugin on top of `session.set()`

**Status:** accepted, 2026-12-30. Implements decision 2 of [0006](0006-sessions-and-auth.md).

## Shape

A separate workspace package, `packages/whippet-lang-oauth` (private, never published), with one entry:

```ts
app.use(
  oauth({
    secret, // the app's secret (0241)
    redirectBase: "https://example.com",
    providers: [
      github({ clientId, clientSecret }),
      google({ clientId, clientSecret }),
      oidc({ id, issuer, clientId, clientSecret }),
    ],
    onSignIn: async ({ provider, profile, tokens, session, returnTo, request }) => {
      await session.set({ userId: await userFor(provider, profile.id) });
    },
    // optional: prefix ("/auth"), redirectTo ("/"), errorPath, onError
  }),
);
```

`oauth()` returns an Elysia instance with two routes: `GET <prefix>/:provider` (start) and
`GET <prefix>/:provider/callback`. Unknown provider ids answer 404.

## Choices

- **No hook in `whippet-lang`.** The plugin is used after `whippet()` (in `app/server.ts`, or after
  `.use(whippet(...))` in an existing app). Elysia applies the Whippet plugin's global `resolve` to the routes of a
  plugin used later (checked with Elysia 1.4.34), so the callback reads `session` from its context at runtime. It is
  checked to have a `set` method; without it the sign-in fails with the reason `no_session` and an error naming the
  fix. Nothing in `packages/whippet` changed.
- **`onSignIn` decides who the visitor is.** The package never creates users or stores tokens. It hands over a
  normalised profile (`id`, `email`, `emailVerified`, `name`, `avatarUrl`, `raw`), the tokens and the session; the
  app calls `session.set()`, which always issues a new session id (0101), so session fixation is prevented by the
  same code as a password sign-in. Its return value is an optional local path; throwing `redirect()` from
  `whippet-lang` is passed through to the Whippet plugin. The type allows `void` so an `async` function with no
  `return` type-checks (one commented `no-invalid-void-type` exception).
- **`redirectBase` is required** and must be a bare origin (`https:`, or `http:` on localhost). Redirect URIs are
  `<redirectBase><prefix>/<id>/callback`, never built from the request's `Host`, and the same string is sent in the
  authorization and token requests, so the provider's exact matching applies.
- **`returnTo`** on the start URL is kept only when it is a local path (one `/`, not `//` or `/\`, no spaces or
  control characters, at most 2048 characters); anything else falls back to `redirectTo`. It travels in the
  encrypted sign-in cookie, not through the provider.
- **Both routes are GET.** Starting a sign-in changes nothing on the server, and the callback must be a GET
  navigation from the provider. The cross-site check (0102) covers only unsafe methods, so it does not get in the
  way; `state` is what protects the callback (0241).
- **No new dependencies.** Everything uses WebCrypto and `fetch` (0242). `elysia` and `whippet-lang` are peer
  dependencies; `bun install` added the workspace package to `bun.lock`.

## Example

`examples/site` does not get a GitHub button. A working sign-in needs a registered OAuth app and real credentials;
mounting it only when `GITHUB_CLIENT_ID` is set would leave code in the example that its tests never run. The flows
are tested in the package against an in-process fake provider (0245), and the docs guide ("Sign in with GitHub or
Google") quotes a type-checked `app/server.ts` from the docs' framework sample project, which resolves
`whippet-lang-oauth` through a `paths` entry in its `tsconfig.json`.
