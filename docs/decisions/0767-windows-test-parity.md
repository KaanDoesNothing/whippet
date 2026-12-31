# 0767: Windows test parity

**Status:** accepted, 2026-12-31. Item 1 of [0021](0021-loop-wave-three.md). No dependency was added; no test is
skipped on any platform.

## What was run

Bun 1.5.0 on Windows 11 (Ryzen 7 5800, other agents using the CPU). Every directory of `packages/whippet/test` was run
on its own, from the repository root (as CI runs `bun test`) and again from `packages/whippet`. The other packages
(`create-whippet`, `eslint-plugin-whippet`, `prettier-plugin-whippet`, `vscode-whippet`, `whippet-lang-oauth`) ran
from the root and from their own folders. `apps/docs`, `apps/playground` and the examples with unit tests (`engine`,
`layers`, `shadcn`, `site`, `vite-app`) ran from the root. End-to-end tests were not part of this work.

## Failures and causes

No failure came from a product bug. Paths, file URLs, line endings and sockets behaved the same as on Linux in every
suite. Three test-side causes explain every failure seen:

1. **The five telemetry tests (request spans, the DevTools trace, the metrics endpoint) were run from the wrong
   folder.** They fail when `bun test` runs in `packages/whippet`, and pass from the repository root on Windows as
   on Linux. Bun reads `bunfig.toml` only from the folder it runs in, and only the root's preloads the `.whip`
   loader, so from the package folder every page import fails. The page answers 500 and records no spans. The
   DevTools test did not notice the 500: it checked that the page contained "hi", and the error text, which names
   "Whippet", contains it.
2. **Twelve more tests fail from `packages/whippet` even with a loader there**, in `fetch`, `integration` and
   `styles`. The loader's project root is `process.cwd()`. From the package folder, component ids lose their
   `packages/whippet/` prefix, which changes fetch payload keys and the hashes of scoped styles, and the admin
   example's templates fall outside the root. These tests are written for the repository root, the way CI runs them.
3. **Tests that run `whippet check` several times hit Bun's 5 s timeout under load.** Each check builds a TypeScript
   program from files just written to the temp folder: 2.4 to 3.5 s on this machine. The Windows file system and
   real-time scanning of new files make it slower than on Linux. `@component > parameters are props` (three checks)
   took 5.2 to 6.6 s, and `listen > whippet check types a topic` took 5.1 s. Whether they fail depends on load, from
   either folder.

## Fixes

1. `packages/whippet/bunfig.toml` preloads `test/preload.ts` for `bun test` in the package. It registers the same
   loader as `src/register.ts`, rooted at the repository root, so both folders give the same results. The DevTools
   test now checks the status and the `<p>hi</p>` element.
2. The same preload fixes the cwd-dependent ids, style hashes and the admin example's root.
3. `test/check/helpers.ts` exports `TYPE_CHECK_TIMEOUT` (30 s). The 14 test files that run `whippet check` pass it to
   `setDefaultTimeout`, which Bun applies per file. A single check that hangs still fails, just later.

## Not changed

`whippet check` itself was not made faster. A TypeScript program per run is what the command does. A user runs one
check per command, not three per test.
