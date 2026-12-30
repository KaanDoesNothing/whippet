# 0081: Tooling docs are generated or checked at build time

**Status:** accepted, 2026-12-30

The brief asks that rule tables come from rule metadata and that error samples be checked against the real
message. Milestone 2's tools were built at the same time as their docs, so the docs build reads them directly.

## Decision

- **ESLint rules.** `apps/docs/lib/lint-rules.ts` imports `eslint-plugin-whippet` (a workspace dev dependency
  of the docs) and reads `rules[*].meta` and `configs.recommended`. The rule table on `/tooling/eslint` and one
  page per rule (`/tooling/eslint/<name>`, one shared template) are generated from it: description, level in
  `recommended`, fix or suggestion, type and messages. While the plugin had no entry point the page said so
  instead of showing a table; once it exists, a plugin with the wrong shape fails the build.
- **Type errors.** The docs build runs `whippet check` (`packages/whippet/src/check`) over every sample, with
  `apps/docs/src/samples/tsconfig.json` (strict options, `.whip` files only). Every sample must type-check
  except `errors/WHIPnnnn.whip`, which must report its code from either the compiler or the checker. The
  WHIP5001–5003 pages, WHIP3002 and the `whippet check` page show the checker's real output. Error docs mark
  codes only the checker reports with `typed: true`, so the page says "whippet check reports".
- **Grammar scopes.** The editor page's list of scopes is read from the grammar file.
- Pages for tools that are not finished say so in a callout at the top, and only claim what the milestone plan
  specifies.

## Consequences

- Type-checking the samples found two problems that were fixed: `reference/if.whip` compared a constant `3`
  with `0` (now a `number` prop with a default), and `errors/WHIP2009.fixed.whip` imported a missing module
  (now `errors/format.ts`).
- The docs build now depends on `typescript` at build time, which is already a root dev dependency, and takes
  about two seconds longer.
- The docs build breaks when the checker or the plugin breaks. That is intended: the docs are a test of both.
