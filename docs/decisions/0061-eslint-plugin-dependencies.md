# 0061: Dependencies of eslint-plugin-whippet

**Status:** accepted, 2026-12-30

## Decision

| Package                                     | Kind             | Why                                                                                                                                                                                                                 |
| ------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@typescript-eslint/parser` `^8.79.0`       | dependency       | Parses the virtual module (decision 0060) into ESTree with a TypeScript-aware scope manager that implements ESLint 10's `addGlobals`. Matches the root `typescript-eslint` version, so the repository has one copy. |
| `whippet-lang` `workspace:*`                | dependency       | The Whippet parser, through `whippet-lang/compiler` (`parse` and the `ast` types).                                                                                                                                  |
| `eslint` `^10.0.0`                          | peer dependency  | The host. The plugin uses ESLint 10's flat config, `context.sourceCode` and `RuleTester`.                                                                                                                           |
| `eslint` `^10.17.0`, `@eslint/js` `^10.0.0` | dev dependencies | `RuleTester` and `Linter` in tests; `@eslint/js` gives the `eslint:recommended` rule list for the admin-example test (the alternative, `builtinRules`, is deprecated). Both are already root dev dependencies.      |

`RuleTester` from `eslint` runs under `bun test`: the tests assign bun's `describe` and `it` to
`RuleTester.describe` and `RuleTester.it`.

## Rejected

- `espree` or `oxc-parser` for the embedded code: neither gives TypeScript-aware scope analysis, and core rules
  such as `no-unused-vars` need it (type-only imports used in `@props` types must count as used).
- `@typescript-eslint/types` and `@typescript-eslint/scope-manager` as direct dependencies for their types: the
  plugin only needs node shapes, which it describes structurally (`EsNode`), and the scope manager type comes
  from the parser's return type.
