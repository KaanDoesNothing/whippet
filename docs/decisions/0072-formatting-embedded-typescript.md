# 0072: Formatting embedded TypeScript

**Status:** accepted, 2026-12-30

## Decision

Embedded code is formatted by Prettier's own TypeScript support through the plugin `embed` API (`textToDoc`), one
piece at a time, according to where it lives. When Prettier fails, or its output does not fit where the code lives,
the code is printed exactly as written.

- **Expressions** (`{expr}` in text and attributes, `@if`, `@let`, the `@for` list and key, `@match`, `@case`,
  `@html`, `guard`, `load`, `state` values and `t.` schemas, prop defaults, action parameter schemas): one expression
  (`__ts_expression`) at unlimited width. Kept as written when the result spans lines or the code has a comment.
  Inside a `"`-quoted attribute value, single quotes are preferred.
- **`on:` handlers**: statements with semicolons, joined with `; ` on one line. Kept as written when a statement spans
  lines or there is a comment.
- **`@for` loop variable**: formatted as `for (const … of x);` and unwrapped.
- **`@import`**: a statement with `semi: false` at `printWidth`, which may break over lines. Kept when it has a comment.
- **Action bodies**: statements with `semi: false` at `printWidth`, indented four spaces.
- **Not formatted**: prop and state types, `@component` parameter lists and `@style` sheets.

## Why

- **Unlimited width, one line only.** Code in a head or an attribute cannot be re-indented safely, and Prettier's
  multi-line layouts differ from the brief: it prints `t.Nullable(t.Object({` over three levels, where the brief hugs
  the object. Keeping multi-line code as written matches the brief and is always correct.
- **Types are kept as written** because Prettier rewrites `{ month: string, cents: number }` to use `;`, which
  differs from the brief's style, and type layout is rarely wrong in a template.
- **Action bodies** are ordinary statements with their own lines, so Prettier's full layout applies. `align` indents
  the lines it breaks but not lines inside template literals, whose whitespace is content.
- `__ts_expression` is a parser Prettier registers for its own Vue and Markdown support. Its double underscore marks
  it internal; if a Prettier release drops it, the expression jobs fail, the code is kept as written, and the tests
  that expect formatted expressions fail loudly.
- Comments in code Prettier may reshape are left alone, because Prettier may move them and a `//` comment followed by
  more code on the same line would swallow that code.
- `embeddedLanguageFormatting: "off"` turns all of this off; only Whippet's own layout is applied.
