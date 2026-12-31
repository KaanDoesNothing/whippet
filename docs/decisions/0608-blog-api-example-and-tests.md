# 0608: The blog API example and tests

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0600](0600-blueprints.md) and [0606](0606-live-queries-listen-a-model.md).

- **`examples/blog-api`:** a posts model over in-memory SQLite, accounts with a memory store, a `posts` policy
  (published posts for every signed-in user, drafts for their author, changes by the author), a blueprint with
  filters, sorts, writable fields and `assign` for the author, and a home page whose `PostList` is a live query.
  A new example rather than `examples/site`, which other work changes at the same time; adding it linked its
  workspace in `bun.lock`.
- **`packages/whippet/test/blueprints/blueprints.test.ts`:** list, filters, sorts, fields, pages, show, create,
  update, delete, `assign`, `scope`, overrides by an `app/api` file, sessions, API token scopes, guests, a model
  without a policy, `405`, `413`, `415`, broken JSON, cross-site posts, startup checks and value reading. Security
  cases: filter injection (unknown names, operators, repeated names, SQL in values), sorting and selecting hidden
  fields, mass assignment (key, timestamps, server-set and unknown fields, `__proto__`), IDOR (another user's draft
  is `404`, their post is `403` to change), oversized and invalid pages.
- **`packages/whippet/test/blueprints/live-query.test.ts`:** a compiled `.whip` component with `listen db.articles`:
  its token, a write streaming a refresh with ids and no row data, the refresh rendering new rows and not unmatched
  ones, the guard refusing after access is taken away, two components hearing one write, `publish: false`, and
  `whippet check` typing the new targets.
- **`examples/blog-api/test/blog-api.e2e.ts`:** Playwright, two browser contexts signed in as two users; one creates
  a post through the API with `fetch`, the other's list updates without a reload; a draft stays hidden and a forged
  `authorId` is `422`.
- Coverage of the new modules: 100% of lines in `blueprints/define.ts`, `blueprints/params.ts` and
  `realtime/model-topic.ts`, 99% in `blueprints/handle.ts`.
