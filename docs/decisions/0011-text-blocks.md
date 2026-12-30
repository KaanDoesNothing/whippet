# 0011: Text blocks and text lines

**Status:** accepted, 2026-12-30

The brief defines `p.` followed by an indented block, and `| text`, without the details below.

**Decision:**

- Every indented line under `tag.` is text, with `{expr}` interpolation and `\{` escapes. A line starting with `//`
  inside a text block is text, not a comment, because a block is content (URLs, code samples).
- The block's own indentation (one level deeper than the element) is removed; any extra indentation stays in the
  text. Each line becomes one `Text` node with `source: "block"`; code generation joins adjacent lines with one
  space, as the brief says.
- `tag(attrs).` also starts a text block, so attributes and text blocks combine.
- `|` may be followed by one space, which is not part of the text. `|` alone is an empty text line.
- `.` followed by other text on the same line (`p. Hello`) is an error (WHIP2003): inline text needs a space after
  the name, a block needs the line to end at the dot.
