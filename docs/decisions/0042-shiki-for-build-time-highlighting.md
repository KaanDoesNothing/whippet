# 0042: Shiki for build-time highlighting

**Status:** accepted, 2026-12-30. The grammar has since moved to `packages/vscode-whippet` ([0080](0080-grammar-in-vscode-whippet.md)).

## Decision

The docs highlight code at build time with Shiki (`shiki ^4.8.3`, a dev dependency of `apps/docs`), using the
`github-light-default` and `github-dark-default` themes (see 0045: the older `github-light` and
`github-dark` themes fail WCAG AA contrast for comments and some variables). `.whip` uses a small TextMate grammar in
`apps/docs/lib/whip.tmLanguage.json` that embeds TypeScript for expressions and imports.

## Why

The brief asks for `.whip` highlighting. Shiki reads TextMate grammars, the same format a VS Code extension
uses, so the grammar can move to `vscode-whippet` in milestone 6. Highlighting at build time means the site
ships HTML and CSS only, with no highlighter in the browser.

## Limits

The grammar is approximate: it colors directives, element names, classes, attributes, strings, comments and
embedded TypeScript, but cannot tell a text block's lines from elements. The real grammar replaces it later.
