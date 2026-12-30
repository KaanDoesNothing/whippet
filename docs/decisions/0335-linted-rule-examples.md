# 0335: ESLint rule pages show examples that ESLint checks

**Status:** accepted, 2026-12-30. Extends [0081](0081-generated-tooling-docs.md).

## Decision

- Every rule of `eslint-plugin-whippet` has `apps/docs/src/samples/lint/<rule>.invalid.whip` and
  `<rule>.valid.whip`.
- `lib/lint-examples.ts` runs ESLint's `Linter` (flat config) with the plugin's recommended config, every Whippet
  rule off except the one being shown. The invalid example must be reported by its rule and parse; the valid one must
  report nothing. A rule without both files fails the build, so a new rule cannot ship without examples.
- The rule page shows both examples (highlighted, through the samples) and the `line:column message` lines ESLint
  printed for the invalid one. `lib/lint-example-data.ts` imports ESLint at runtime, so it is not bundled.
- The valid examples are ordinary samples: compiled and type-checked. An invalid example may also be a compile error
  (a duplicate attribute is WHIP3001 too), so `lint/*.invalid` samples skip the compile check; ESLint checks them.

## Consequences

The rule pages are generated from metadata and examples only; there is still no hand-written text per rule. Rules
that need an explanation longer than their description should get one in `meta.docs`.
