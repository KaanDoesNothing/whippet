# 0567: Personal API tokens and 401

**Status:** accepted, 2026-12-30.

- Created and revoked on the settings page, with a name, scopes (only those in `apiTokens.scopes` are kept) and a
  lifetime up to `apiTokens.maxAge` (default 90 days, at most 366). Stored hashed; the last use is written at most
  once a minute.
- **Only under `/api`.** `Authorization: Bearer whp_…` is read for server routes only, never for pages or form posts.
- **`Unauthorized`**, next to `Forbidden` in `server/forbidden.ts`, is thrown by `requireUser` under `/api` and
  answered by the API error handler with `401 {"status":401,"error":"Unauthorized"}` and `WWW-Authenticate: Bearer`.
- `requireUser(ctx, { scope })` answers 403 for a token without the scope.
