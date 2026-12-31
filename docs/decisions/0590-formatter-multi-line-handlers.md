# 0590: The formatter keeps multi-line handlers as blocks

**Status:** accepted, 2026-12-30. Fixes gap 5 of [0529](0529-ui-kit-tests-and-gaps.md); refines [0071](0071-formatter-layout.md).

## Problem

`whippet fmt` printed every `on:` value on the attribute's line. A handler Prettier could join became one line of
several hundred columns; one it could not join (a comment, an object literal broken over lines, an `if` without
braces) was copied as written right after the `{`, giving `on:click={const x = …;` and `…;}`. The UI kit was kept
out of `fmt:check` because of it.

## Decision

- A handler written on one line is printed as before: Prettier's statements joined with `; `.
- A handler written over several lines (the attribute's source holds a line break) is a block: `{` ends the
  attribute's line, Prettier prints the statements one level deeper with semicolons at the print width, and `}`
  closes on its own line at the attribute's indentation. The attribute list breaks, one attribute per line.
- Comments are allowed in a block: Prettier keeps them on their lines. Lines inside template literals are not
  re-indented (`align`, as for action bodies).
- The embed step keeps each handler's Prettier document; the printer lays it out once it knows the depth, so the
  width is right and formatting twice changes nothing.
- When Prettier cannot parse the handler, or embedded formatting is off, the braces and everything between them
  stay exactly as written.

The author's choice of one line or a block is kept, the same rule as attribute lists (0071).

## Checks

- `packages/prettier-plugin-whippet/test/format.test.ts`: joining, semicolon-free statements, comments, template
  literals, width breaking, formatting off.
- The corpus test asserts it covers the UI kit, every example and the `create-whippet` templates; each file is
  formatted twice and compiled before and after.
- Root `fmt:check` now covers `packages/whippet/src/ui`, `packages/create-whippet/templates` and every example
  except `examples/admin`, whose views are copied verbatim from the brief.
