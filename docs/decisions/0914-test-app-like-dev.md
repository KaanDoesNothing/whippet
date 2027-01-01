# 0914: createTestApp builds the app as whippet dev does

**Status:** accepted, 2027-01-01. Found by the magazine (0910). Fixes [0442](0442-test-utilities.md)'s promise that
the test app is built "the way `whippet dev` does".

## Problem

The magazine's feeds are Elysia routes added by a module (`whippet.addPlugin`). In `whippet dev` they answered; in
`createTestApp` they were 404. Two gaps:

1. `createTestApp` merged the test's overrides with `{ ...loaded, ...options.config }`, even without overrides. The
   project that `loadConfig` resolved (the modules' plugins and hooks) is found by the config object, so the copy
   had none: module plugins and `app:created` hooks never ran. Module pages and server routes still worked, because
   they travel inside the config's `pages` and `api` lists, which hid the gap.
2. `app/server.ts` was never applied. `whippet dev` and the built server apply it after `createApp`; the test app
   did not, so its routes were missing in tests (the site example's tests apply it by hand).

## Decision

- `withOverrides(config, overrides)` in `modules/project.ts` merges and carries the resolved project over to the
  merged object; without overrides the loaded config is used as it is.
- `createTestApp` applies the project's `app/server.ts`, or a layer's, with the same `applyServer` as `whippet dev`.
- No change for apps without modules or `app/server.ts`.

Test: `packages/whippet/test/test-utils/test-utils.test.ts` reaches a module's plugin route and an `app/server.ts`
route, with and without overrides.
