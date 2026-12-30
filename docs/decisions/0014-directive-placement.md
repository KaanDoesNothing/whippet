# 0014: Where directives may appear

**Status:** accepted, 2026-12-30

**Decision:**

- Sections (`@import`, `@props`, `@route`, `@server`, `@client`, `@style`) must be at the top level, without
  indentation. An indented section is WHIP2002 and is not added to the file.
- `@else`/`@else if` must directly follow `@if` or `@else if` at the same indentation, `@empty` must follow `@for`,
  and `@slot` must be a direct child of a component call. Blank lines and comments between them are allowed.
  Anything else is WHIP2007.
- Inside `@match`, only `@case` and `@default` may appear directly (WHIP2011, a new code "Unexpected content"). A
  `@match` with no branches is WHIP2010. A second `@default` is WHIP2011.
- `@case` takes one expression. Several values per case are not supported in milestone 1.
- `@component` may appear anywhere in the markup, and its name must start with a capital letter.
- `@children`, `@doctype`, `@whippetHead`, `@render name`, `@html`, `@let` and `|` lines take no indented children
  (WHIP1003). Directives without arguments report extra text with WHIP2011.
- Inside `@style`, the indented block is the stylesheet, verbatim; `{` and `//` belong to CSS.
