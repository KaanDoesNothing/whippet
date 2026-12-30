# 0141: Importing and calling components in Markdown

**Status:** accepted, 2026-12-30. Details decision 2 of [0004](0004-full-framework-scope.md).

## Imports: a frontmatter `imports:` map

```markdown
---
title: Getting started
imports:
  Callout: ../components/Callout.whip
  Ui: ../components/ui.ts
---
```

Each key is a component name (capital first letter), each value a module specifier written unchanged into
`import Name from "specifier";`. Rejected: `@import` lines at the top of the body. They would look like Whippet
directives inside Markdown, a renderer that does not know Whippet would show them as text, and the frontmatter is
already the place for metadata every Markdown tool skips. `imports` is removed from the exported `frontmatter`,
so collection schemas do not need to allow it. Only default imports are supported; a namespace object exported
as a default (`Ui`) allows `::Ui.Card`.

## Directives

- A line whose first characters, at the current indentation, are `::` is a directive: `::Name` or
  `::Name(attrs)`. It is a directive anywhere except inside a fenced code block (indented code needs four
  spaces, so it never starts at the current indentation). It ends a paragraph or list before it.
- Attributes use the template's attribute parser on the whole file, so `"text {expr}"`, `{expr}`, `{name}`,
  `{...spread}`, bare names and multi-line lists work exactly as in `.whip` files, with exact positions.
  Expressions see the module scope: the imports and `frontmatter`. Class toggles, `style:`, `on:` and `bind:`
  are WHIP6005: they describe elements, not props.
- **Block form:** the following lines indented at least two spaces deeper, and blank lines between them, are the
  component's children (`@children`), compiled as Markdown with the two spaces removed. Children may hold
  directives. There are no named slots in Markdown; a component that needs them is called from a `.whip` file.
- Text after the closing parenthesis on the same line is WHIP6003, with a suggestion to indent it below as
  children.

## Open problem: Markdown formatters break the block form

To CommonMark, `::Callout(...)` followed by indented lines is one paragraph whose continuation lines have
insignificant indentation, so Prettier (and any CommonMark formatter) removes the two spaces and turns the
children into text after the directive. Until the Whippet formatter handles `.md` files, a block directive is
protected with `<!-- prettier-ignore -->` on the line before it. HTML comments are dropped from the output when
raw HTML is off (0143), so the comment costs nothing. Alternatives to discuss before the docs move to Markdown:
`.prettierignore` for content folders, `prettier-plugin-whippet` formatting `.md`, or a closing form such as
`::Callout(...)` … `::` that needs no indentation. Changing the syntax is left to the user (decision 0004 fixed it).

## Implementation note

Each directive becomes a placeholder paragraph (`WHIPMD<n>X<i>X`, with `n` chosen so the prefix does not occur
in the file) and the body is rendered as one Markdown document, so reference links defined anywhere work
everywhere. Children render when their placeholder is met, so headings inside them get ids and table-of-contents
positions in document order. A placeholder inside a raw HTML block (only possible with `allowHtml`) still
renders the component in place.

## Lead decision on formatting (2026-12-30)

The block syntax stays as decision 0004 describes. Changing it to fit one formatter would make the language
worse for everyone else, and the indentation rule matches the rest of Whippet. Prettier's Markdown printer
flattens the indented children, so:

- This repository puts its Markdown content folders in `.prettierignore` when the docs move to Markdown.
- The docs for `::Name` say so plainly and show the `<!-- prettier-ignore -->` line for projects that format
  Markdown with Prettier.
- Teaching `prettier-plugin-whippet` to format `.md` files is left for milestone 8, when the tooling is finished.
