---
title: API tokens
description: "Personal API tokens from the accounts settings page: hashed, scoped and expiring, sent as Authorization: Bearer to server routes."
imports:
  Snippet: ../../../components/Snippet.whip
---

Users create personal API tokens on the [accounts](/guides/accounts) settings page, to call your server routes from scripts. A token is shown once, then only its name, scopes and dates. Send it as `Authorization: Bearer whp_…`; `requireUser(ctx)` then answers its user.

::Snippet(file="examples/site/app/api/whoami.ts")

A route that changes data asks for a scope:

::Snippet(file="framework/app/api/posts/[id].ts")

## How it works

- A token is `whp_` and 32 random bytes. Only its SHA-256 is stored, with the user, a name, the scopes and when it expires and was last used.
- Bearer tokens count only under `/api`. A page, a form post or the settings page never accepts one, so a token cannot sign anyone in to the site.
- `requireUser(ctx)` answers 401 with `WWW-Authenticate: Bearer` without a valid token or session, and 403 when `scope` is missing from the token. A browser session may use every scope.
- The settings page lists tokens and revokes them one by one. Deleting the account deletes its tokens.

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `apiTokens.maxAge` | duration, at most `"366d"` | `"90d"` | `"30d"` |
| `apiTokens.scopes` | strings users may choose | none | `["posts:read", "posts:write"]` |
| `apiTokens` | `false` | on | turns tokens off |

A user picks a lifetime up to `maxAge`; a token without one lasts `maxAge`.

## Security

- Tokens are compared by hash, so the store holds nothing a thief could use.
- Scopes a user ticks are kept only when they are in `apiTokens.scopes`.
- The new token reaches the page once, in an encrypted cookie that lasts a minute.

## Limits

- The last use is recorded at most once a minute per token.
- There are no per-token rate limits; add `rateLimit` to the routes that need one.
