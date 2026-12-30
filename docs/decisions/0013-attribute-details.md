# 0013: Attribute list details

**Status:** accepted, 2026-12-30

The brief's attribute table leaves some edge cases open. The parser resolves them as follows.

- Quoted values may use `"` or `'`. Inside, `{expr}` interpolates and `\{` is a literal brace. There is no other
  escape: use the other quote character, or `{'"'}`.
- Unquoted values (`type=submit`) are an error (WHIP2004) that suggests quotes or braces.
- Spaces around `=` are an error, because `a = "x"` reads as three attributes in Pug-like syntax.
- Commas between attributes are an error with the suggestion to remove them.
- Inside a multi-line list, a line starting with `//` is a comment.
- `{name}` takes only a plain identifier, and `{...expr}` a spread. Anything else in bare braces is an error.
- `on:` values are parsed as statements (so `a(); b = 1` works); every other `{}` value is one expression.
- In `on:event.mod.mod`, a timing such as `300ms` or `2s` joins the modifier before it: `debounce.300ms`.
- Duplicate attributes are not reported by the parser; they are an analysis concern (WHIP3001).
