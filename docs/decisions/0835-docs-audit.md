# 0835: Documentation audit: examples on every export, CLI help, British spelling

**Status:** accepted, 2026-12-31. Item 3 of [0023](0023-loop-wave-five.md). Extends
[0333](0333-api-reference-from-tsdoc.md) and [0626](0626-docs-navigation-and-terms.md). Raised for review: the
spelling rule is new.

## Problem

The audit compared the docs with the code: every public export, CLI command and flag, config key and error code,
the guides for features since milestone 9, the samples and the terms.

- 111 public exports had TSDoc but no `@example`, although CLAUDE.md requires one on every export. The API
  reference only covered `whippet-lang`, not `eslint-plugin-whippet`, `prettier-plugin-whippet` or
  `whippet-lang-oauth`, and nothing failed when an example was missing.
- `whippet <command> --help` answered "Unknown option --help" with exit 2 for 13 commands, `check` and `types`
  included, whose help listed `-h`. The CLI page had no section for `db`, `make:migration`, `task`, `jobs` or
  `flags`.
- Six config keys had no TSDoc, so their entries on the options page were blank, and five folder keys did not say
  their defaults.
- 21 TypeScript snippets next to the template samples were shown but never type-checked.
- Prose mixed British and American spelling (`behaviour` and `behavior`, `recognised` and `recognized`), and the
  conventions said nothing about it.

## Decision

- **Examples.** The API reference fails the build when an export has no TSDoc or no `@example`, and covers the
  companion packages' entry points, one page each. `apps/docs/lib/api-docs.test.ts` checks the same, and that every
  key of `whippet.config.ts` has TSDoc. `vscode-whippet` exports only grammar files and `create-whippet` is a
  command, so they have no API page.
- **CLI help.** The usage line of each command without a help screen of its own lives in `src/cli/usage.ts`;
  `whippet <command> --help` (or `-h`) prints it with exit 0. `apps/docs/test/cli-reference.test.ts` runs every
  command's `--help` and fails when an option, subcommand or default it prints is missing from that command's
  section of `reference/cli.md`.
- **Error numbers.** The error index lists the numbers that no code has (WHIP3022 to 3024, WHIP3027 to 3029), left
  free while features were built side by side. Codes are still never reused.
- **Samples.** The samples' `tsconfig.json` includes their `.ts` files, with Bun types. `styles/postcss.config.ts`
  stays out: it imports `autoprefixer`, which readers install themselves.
- **Spelling.** Prose in the docs, README, TSDoc and messages uses British spelling (`behaviour`, `colour`,
  `initialise`, `defence`, `cancelled`), which most of the docs already used. Names keep the spelling of the API,
  CSS or product they name: `colorMode` and its "color mode" guide, `text-center`, `scroll-behavior`,
  `analyze.ts`, shadcn's `baseColor`. `docs/conventions.md` says so.

## Not done

- The Markdown code fences that compare Whippet with htmx, Livewire, Vue and Pug are not checked, as their pages
  say: they are other tools' code.
- Existing TSDoc and runtime messages were not swept for American spelling; they follow the rule when touched.
