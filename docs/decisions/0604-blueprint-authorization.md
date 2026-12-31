# 0604: Blueprints are authorized by policies, denied by default

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0600](0600-blueprints.md); uses [0565](0565-authorization.md)
and [0567](0567-api-tokens.md).

- **Abilities** are `"<policy>.<action>"` with the blueprint's action names (`posts.list`, `posts.show`,
  `posts.create`, `posts.update`, `posts.delete`), checked with `can(ctx, ...)` before anything is read or
  validated. One vocabulary for routes and rules rather than Laravel's `viewAny`/`view`.
- **The policy defaults to the model key.** Without a registered policy of that name, `can` refuses and every request
  is refused: exposing a model needs a policy, written on purpose. There is no `public` switch; a policy whose rules
  return `true` is that switch, visible in code.
- **Guests get 401** with `WWW-Authenticate: Bearer`, users the policy refuses get `403`.
- **Per row (IDOR).** Show, update and delete load the row (within `scope`) and check `show` with it: a row the user
  may not see is `404`, the same answer as a missing id, so ids cannot be probed. Then update and delete check their
  own rule with the row (`403`). A list leaves out rows that fail `show`; `scope` does the same filtering in SQL and
  should match the rule so pages are full.
- **List and create** pass no subject: there is no row yet. A rule that needs the input uses `scope`/`assign` or an
  `app/api` route.
- **Tokens.** With an API token the ability must be among the token's scopes, so `apiTokens.scopes` should list
  the blueprint abilities a user may delegate (`posts.list`, `posts.create`).
- Authorization needs the accounts system: without it there is no user, and everything is `401`.
