# 0485: Warning about a live or client component without `@whippetHead`

**Status:** accepted, 2026-12-30. Closes the gap named in [0192](0192-runtime-in-whippet-head.md).

## Decision

- **Development warning.** When a page rendered a live component, or HTML with `data-w-client`, and no
  `@whippetHead` marker is in the output, `renderWithHead` calls the page styles' `missingHead`, which only
  development sets. It warns once per page and process, naming the page and the fix.
- **ESLint rule `whippet/require-head`** (recommended as `warn`): a layout (`_layout.whip`), or a template with its
  own `@server` or `@client` section, that writes a `head` element must hold
  `@whippetHead`. A standalone document without them, rendered by hand (the admin example's login view), may
  write its own head. It is a per-file check, so it is cheap; it cannot see a page whose layouts write no head at all,
  which the runtime warning covers.

Production stays silent: the warning is for the developer, and the page still renders.

## Tests

`packages/whippet/test/server/missing-head.test.ts` and `packages/eslint-plugin-whippet/test/require-head.test.ts`;
the docs build checks the rule's samples in `apps/docs/src/samples/lint/`.
