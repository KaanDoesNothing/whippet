# 0446: Auto-imports are added outside the compiler, with positions kept

**Status:** accepted, 2026-12-30. With [0445](0445-auto-imports-config.md).

## Which names a template needs

`usedFreeNames` parses the template, builds its shadow (the TypeScript module `whippet check` type-checks, 0050) and
walks it with oxc (`parseModule`, a new pure export of `compiler/ts.ts`, the only module that imports oxc). A table
name is needed when it appears as a value reference and nothing in the file binds it: imports, props, `@let`, loop
variables, parameters, local components. Member names, object keys, labels, `import { a as b }` names and types do not
count. A name bound anywhere in the file is never auto-imported (conservative: the author's own code always wins). A
component never imports itself. Text that merely contains a name (`p Card details`) is not code and never counts.

## Loader

The `.whip` loader puts one `@import` line per needed module before the source (`@import Card from "../components/
Card.whip"`, `@import { money } from "../format"`), compiles that, then moves every diagnostic back by the added lines
and characters (a problem inside the added lines, which cannot happen with generated imports, lands at 1:1), and fixes
the development `// file:line:col` comments. Code frames are drawn from the file as written. Because the lines are
real `@import`s, styles of auto-imported components (0151), client bundles and live registration behave exactly as
with written imports.

Rejected: prepending imports to the compiled module instead. It keeps positions trivially but misses everything the
compiler derives from `@import` (component styles, the build's style graph).

## `whippet check` and the language server

They append `import` statements to the end of the shadow, after every mapped range, so no mapping moves and hover,
definitions and errors keep their positions.

## Limits

`.md` files do not get auto-imports (their components come from frontmatter). See 0449.
