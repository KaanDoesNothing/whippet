# 0591: `class:name={...}` gets a warning (WHIP3031)

**Status:** accepted, 2026-12-30. Fixes gap 2 of [0529](0529-ui-kit-tests-and-gaps.md).

## Problem

Other template languages toggle a class with `class:name={...}`. Whippet's toggle is `.name={...}`; `class:name`
parses as an ordinary attribute, so the element gets an attribute named `class:name` and the class never changes.
Nothing said so.

## Decision

- Analysis reports **WHIP3031**, a **warning**, for an attribute named `class:<name>` on an element or a component
  call, with the suggestion `Write .<name>={...} to add the class "<name>" while the value is true.`
- A warning and not an error: the attribute is valid HTML, an app might mean it, and the brief's syntax is
  unchanged. The file still compiles.
- The error page has a failing and a fixed sample. The docs build checks error samples for a diagnostic with the
  code at any severity (`apps/docs/lib/samples.ts`), since this one is a warning.
- The elements reference names the warning next to `.active={on}`.

## Tests

`packages/whippet/test/codegen/analyze.test.ts`: the warning and its suggestion on elements and components, no
warning for `class`, `.name={...}`, `xlink:href` or `classy`, and the file still compiling.
