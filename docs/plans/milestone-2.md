# Milestone 2 plan

**Build:** `whippet check`, typed props, ESLint parser and first rules, formatter, highlighting.
**Done when:** a misspelled prop fails with the right line and column, and formatting twice changes nothing.

## Scope

1. **Shadow TypeScript** (`compiler/shadow.ts`, pure). Turns a parsed `.whip` file into a TypeScript module
   that type-checks every embedded expression in its real scope (props, `@let`, loop variables, `@component`
   parameters, imports), plus a mapping table from shadow offsets back to `.whip` spans. Component calls become
   checked object literals, so `StatTile(lable="x")` is an excess-property error on `lable`. The same output
   feeds `whippet check` and the ESLint parser.
2. **Typed props for TypeScript importers.** `whippet check` (and `whippet types`) writes a declaration per
   `.whip` file so `render(Login, { eror: null })` in a `.ts` route fails. Uses TypeScript's
   `allowArbitraryExtensions` (`Login.d.whip.ts`), generated into `.whippet/types` and picked up via `rootDirs`.
3. **CLI** (`src/cli.ts`, bin `whippet`): `whippet check [paths]` runs the compiler diagnostics and the
   TypeScript checker and prints code frames at `.whip` positions; `whippet fmt [--check] [paths]`.
   `typescript` becomes an optional peer dependency used only by `check`.
4. **ESLint** (`packages/eslint-plugin-whippet`): a parser that exposes the template tree and the embedded
   TypeScript with original positions (built on the shadow module and `@typescript-eslint/parser`), flat-config
   `recommended`, and the first rules: `no-raw-html`, `valid-key`, `no-duplicate-attributes`, `button-has-type`,
   `img-has-alt`, `label-has-control`, `no-sensitive-state`, `prefer-class-shorthand`. Core rules such as
   `no-unused-vars` work inside expressions without reporting compiler-proved identifiers.
5. **Formatter** (`packages/prettier-plugin-whippet`): canonical printing of every construct, embedded
   TypeScript formatted by Prettier's own TypeScript printer. Idempotent on every fixture, the admin example,
   the docs site and fuzzed input that parses.
6. **Highlighting** (`packages/vscode-whippet`, grammar only for now): the TextMate grammar moves out of the docs
   app into the package, with tokenization tests. The full extension is milestone 8.
7. **Docs:** reference pages for `whippet check`, `whippet fmt`, the ESLint plugin and each rule (rule tables
   generated from rule metadata), plus pages for any new error codes.

## Work split (parallel agents)

| Agent       | Owns                                                                                  | Records   |
| ----------- | ------------------------------------------------------------------------------------- | --------- |
| Check       | `compiler/shadow.ts`, `src/cli.ts`, `src/check/`, typed-props tests                   | 0050–0059 |
| ESLint      | `packages/eslint-plugin-whippet/`                                                     | 0060–0069 |
| Formatter   | `packages/prettier-plugin-whippet/`, `whippet fmt` glue in `src/fmt.ts`               | 0070–0079 |
| Highlighting and docs | `packages/vscode-whippet/`, `apps/docs/` pages for this milestone           | 0080–0089 |

Root files (`package.json`, `eslint.config.ts`, `tsconfig.json`, CI) are changed by the lead only; agents ask for
changes in their report. The ESLint agent starts with template-only rules and switches to the shadow module once
the Check agent's `compiler/shadow.ts` is in place.
