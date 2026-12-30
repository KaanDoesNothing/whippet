# 0162: `@markdown` blocks in templates

**Status:** accepted, 2026-12-30. Implements item 2 of [0004](0004-full-framework-scope.md) and of
[milestone 4](../plans/milestone-4.md). The syntax is the one 0004 shows; nothing is added beyond it.

## Syntax

```pug
section.intro
  @markdown
    # Hello {user.name}
    This is **Markdown**, with escaped interpolation.
```

Parsed like a `tag.` text block (decision 0011): every line indented deeper than the directive belongs to it, the
block's own indentation is removed and extra indentation is kept, `//` lines are text, `{expr}` interpolates and
`\{` is a literal brace. Two differences, because Markdown needs them: blank lines inside the block are kept, and
lines are joined with line breaks rather than spaces. `@markdown` takes no argument (WHIP2011) and needs at least
one line (WHIP2010). The new AST node `MarkdownBlock` (`kind: "Markdown"`: a `Template` and a span) is additive.

## Compilation

The Markdown is rendered **at compile time** by the `.md` renderer (decision 0143), with raw HTML always off and
the config's highlighter (0160). Each expression is replaced by a placeholder first; the rendered HTML is split at
the placeholders, and the module concatenates the static HTML with `$w.escape(value)`. A value is therefore never
parsed as Markdown or HTML.

**Placeholders cannot be forged.** They are made of private-use characters (U+E000 and up), chosen so that none of
them occurs anywhere in the file, so template text cannot contain one; values are inserted after the split, so a
value cannot either. Heading ids are computed from the heading text without placeholders: `# Hello {name}` gets
the id `hello` for every visitor.

**Positions.** A placeholder outside a tag is text and is escaped. Inside a tag it is an attribute value: allowed
in `alt` and `title` (escaped, quotes included) and **WHIP6008** anywhere else: a link `href` or image `src` (the
URL allow list of 0021 ran at compile time on the placeholder, not on the value, and a value could be
`javascript:`), a code fence's language (`class`), or an autolink. A placeholder that disappears or repeats (for
example inside a URL that WHIP6007 replaced) is WHIP6008 too. The suggestion is to write the link as an element,
`a(href={url})`, whose URL is checked at render time. Rejected: checking URLs at render time inside the Markdown
output, which needs attribute-aware splitting of rendered HTML for a case that elements already cover.

## Tooling

- `whippet check` types the expressions in their scope (the shadow emits them like text).
- ESLint: a `WhipMarkdown` node with `content` (a template), so rules see the expressions at their positions.
- The formatter prints the block **verbatim**: lines, indentation and blank lines as written, trailing spaces
  removed, expressions untouched. Markdown gives spacing a meaning, and inside a code fence every blank line counts.
- The VS Code grammar highlights `@markdown` as a directive and its lines as text with interpolation
  (`meta.text.markdown.whip`). It does not highlight Markdown syntax inside the block.

## Not done

Elements rendered from a `@markdown` block do not get the component's scoped-style attribute (decision 0150);
style them from `@style global`, or with `:global(...)` under a scoped wrapper. `::Name` directives are not
available inside `@markdown`: a template calls components directly.
