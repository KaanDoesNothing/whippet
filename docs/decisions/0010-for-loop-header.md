# 0010: How the `@for` header is split

**Status:** accepted, 2026-12-30

The brief writes `@for item, index in items key item.id` but does not say how `in` and `key` are found when the
expressions around them contain the same words.

**Decision:** the parser looks for `in` and then `key` as standalone words, with whitespace on both sides (or at
the end of the line), outside brackets, strings, template literals and comments. The first match wins.

- `@for x in obj.key key x` works: `.key` is not preceded by whitespace.
- `@for { a, b }, i in pairs` works: the comma inside the braces is not at the top level.
- An iterable that itself uses the `in` operator at the top level (`@for x in a in b`) is not supported; wrap it
  in parentheses.
- The loop index must be a plain name. Errors use WHIP2006.
