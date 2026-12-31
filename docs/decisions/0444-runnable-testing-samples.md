# 0444: The testing guide's samples run

**Status:** accepted, 2026-12-30. Follows [0331](0331-checked-tutorial.md) and [0330](0330-docs-completeness-audit.md),
which left the testing samples type-checked only.

- The testing guide now quotes `apps/docs/src/samples/testing`, a small project of its own (config, `bunfig.toml`
  preload, a component, a live counter behind `requireSession`, three pages) with `renderComponent`,
  `createTestApp`/`signIn` and `callAction` tests and a Playwright test.
- `apps/docs/test/testing-samples.test.ts` runs `bun test` in that folder, as a reader would, during `bun run test`;
  `apps/docs/test/testing-samples.e2e.ts` runs the browser sample by path in the e2e suite. The root `bunfig.toml`
  still ignores `apps/docs/src/samples/**`, so the samples never run twice or with the wrong preload.
- `lib/typecheck.ts` type-checks the folder as a subproject, like `framework/` and `tutorial/`.
- The framework sample's old `test/` files stay as they were; the guide no longer shows them.
