# 0071: Formatter layout of attribute and parameter lists

**Status:** accepted, 2026-12-30

## Context

The brief breaks some attribute lists over lines and keeps others on one line, and its choices do not follow a
width: `button(` in `Orders.whip` is broken at 110 columns while `input(` in `Users.whip` stays on one line at 110
columns. No width rule reproduces both.

## Decision

- Attributes are separated by one space; spaces inside `{}` around code are removed; values use double quotes unless
  their literal text holds a `"`. `div()` becomes `div`; a component call keeps `()`.
- An attribute list goes over several lines, one attribute per line and the `)` on its own line followed by the
  inline text (`) Menu`), when **any** of these hold:
  - it was written with a line break right after `(` (the author's choice is kept, as Prettier keeps an object
    literal expanded when its first property is on a new line);
  - it holds a comment or a value that spans lines;
  - the line up to and including `)` (or the `.` of a text block) is wider than `printWidth`. Inline text after the
    list is not counted, because breaking the list does not shorten it.
- Otherwise the list is printed on one line. To collapse a broken list, join its first attribute onto the `(` line.
- `action name(params)` follows the same rule, with a trailing comma after each parameter when broken, as in the
  brief's `Orders.whip`.
- `@match` arms, `@slot` blocks and default content are printed in the order they were written.

## Consequences

With the repository's `printWidth` of 120, every admin view prints exactly as in the brief except one line of
`Settings.whip`: `input(type="email" … aria-describedby="email-error")` is 121 columns, so it breaks.
