# 0904: The app starter comes with tests

**Status:** accepted by the lead, 2027-01-01. Closes a papercut of finding 9 of
[0870](0870-dogfooding-findings.md) (low). Builds on [0221](0221-starter-templates.md). No new dependency.

## Problem

The testing guide tells a project to add a `bunfig.toml` that preloads the `.whip` loader before `bun test` can
import a page. The `app` starter, the one with accounts and a database, had none, so its first test failed on the
import, and a test that did run would have opened `app.sqlite`.

## Decision

- The `app` template gets what the tracker has: `bunfig.toml` preloading `preload.ts` (the loader, as in the
  testing guide) and, under `[test]`, `test/setup.ts`, which sets `DATABASE_PATH` to `:memory:` and a test-only
  `WHIPPET_SECRET` unless they are set. Each test also imports `./setup` first, which also registers the loader, so
  it runs the same from a folder without that `bunfig.toml` (the repository root, which tests the template in
  place, or `packages/create-whippet`).
- `test/pages.test.ts` runs the app in memory with `createTestApp`: the home page renders, and `/notes` sends a
  signed-out visitor to `/login`. `bun run test` runs them; the README and the "Create a project" tree list the
  files.
- The `minimal` and `content` starters stay without tests: they have no database, and the testing guide's setup is
  two files to copy.
- create-whippet's test of the `app` template runs `bun run test` in the generated project.
