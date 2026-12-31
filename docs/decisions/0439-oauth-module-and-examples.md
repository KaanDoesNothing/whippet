# 0439: The OAuth module, the layers example and tests

**Status:** accepted, 2026-12-30.

- `whippet-lang-oauth` exports `oauthModule(options)` (name `whippet-lang-oauth`, config key `oauth`). It calls
  `addPlugin(oauth({ ...options, secret: options.secret ?? config.secret }))`. `oauth()` is unchanged, so
  `app.use(oauth(...))` in `app/server.ts` and in existing apps keeps working.
- `examples/layers` is a new workspace package (`bun install` added it to `bun.lock`; no new dependency). It is a
  project with a base layer in `base/` (layout, home and about pages, `robots.txt`, a head tag) whose about page the
  project replaces, and a local module, `modules/analytics.ts`, that adds a script served from its own public folder
  and the `/api/views` route. The module is not added to `examples/site`: the site's responses are compared byte
  for byte with `examples/dropin` (0114), which mounts the plugin directly.
- Tests: `packages/whippet/test/modules/` (units, a project served through `createApp`, and a real build started
  after its layer folder was moved away), `packages/whippet-lang-oauth/test/module.test.ts` and
  `examples/layers/test/layers.test.ts`.

## Follow-up

Add `bun packages/whippet/src/cli.ts check examples/layers` to `typecheck` in the root `package.json`, which other
work is editing at the same time.
