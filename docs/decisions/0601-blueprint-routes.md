# 0601: Blueprint routes, overrides and DevTools

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0600](0600-blueprints.md).

- `GET /api/<key>` list, `POST /api/<key>` create, `GET /api/<key>/:id` show, `PATCH /api/<key>/:id` update,
  `DELETE /api/<key>/:id` delete. `PUT` is not an update: a partial `PATCH` is what the handler does, and a `PUT`
  that silently behaved as a patch would surprise. Every method in `GET POST PUT PATCH DELETE` is registered on a
  path that has at least one action, so a missing one answers `405` with `Allow`.
- **Overrides.** A server route in `app/api` whose path has the same shape (parameter names ignored, so
  `posts/[postId].ts` counts) replaces the generated endpoints of that path, all methods: the file's own exports and
  its `405`s then apply. Elysia would otherwise refuse two handlers for one path.
- **Errors outside the handler** (`PARSE` for broken JSON) are answered in JSON under `/api` when the app has
  blueprints, as for server routes (0213).
- **DevTools.** Blueprint paths are added to the recorded API routes with the file `(blueprint <key>)`.
- **Body limit.** The same `bodyLimit` hook as server routes, with `http.maxBody` (0480).
- **No shared cache.** Answers carry `cache-control: private, no-store` and do not go through the route rules
  cache: a list depends on who asks, and a `cached` rule over `/api/**` must never serve one user's rows to
  another.
