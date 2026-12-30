# 0080: The TextMate grammar lives in `packages/vscode-whippet`

**Status:** accepted, 2026-12-30. Follows [0042](0042-shiki-for-build-time-highlighting.md), whose grammar it
replaces.

## Decision

- The `.whip` grammar moves from `apps/docs/lib/whip.tmLanguage.json` to
  `packages/vscode-whippet/syntaxes/whip.tmLanguage.json`. The package is private, with a VS Code manifest
  (`contributes.languages` and `grammars`, scope `source.whip`) and a `language-configuration.json` (`//`
  comments, brackets, `offSide` folding by indentation). The docs import the grammar from the package
  (`vscode-whippet` is a workspace dev dependency of `apps/docs`), so site and editor use the same file.
- The grammar covers every construct in the brief and the decisions: the sections (`@import`, `@props`,
  `@route`, `@server`, `@client` with TypeScript inside and `guard`/`state`/`load`/`action` marked; `@style`
  embedding CSS, SCSS, Sass or Less), all directives, element/class/id shorthand, components, attributes
  (`on:event.modifiers` with statements, `bind:`, `show`, `.class` toggles, `style:prop`, spreads, `{name}`),
  `{expr}` as TypeScript, text after an element, `|` lines, `p.` text blocks, literal HTML and entities in text,
  `\{` escapes and `//` comments.
- Sections and text blocks use TextMate `while` rules, so they end exactly at the first line with less
  indentation, even if embedded code is left unbalanced while typing.
- Whippet's own scopes end in `.whip` and follow common TextMate names (`entity.name.tag`,
  `entity.other.attribute-name.*`, `keyword.control.directive`, `storage.type.*` for `state`/`load`/`action`/
  `guard`), so existing themes color them without changes. The docs' editor page lists them, read from the grammar.
- `shiki` is a dev dependency of `vscode-whippet`, for tokenization tests. It is the same version the docs use
  (0042) and runs the same engine as VS Code (vscode-textmate with Oniguruma), so the tests assert on the scopes an
  editor would see. Tests check representative lines of every construct, and that no line of the admin example or
  the docs site starts with an unrecognized token.

## Limits

- A text block is recognized only when the element's attribute list fits on one line (`p(class="x").`).
  TextMate matches a rule's start on one line, and a multi-line `p(` … `).` is rare.
- No semantic coloring: props, `@let` names and loop variables look alike. That needs the language server
  (milestone 8).
