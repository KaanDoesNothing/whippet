# vscode-whippet

Syntax highlighting for [Whippet](../../README.md) (`.whip`) templates in VS Code and any other tool that reads
TextMate grammars, such as Shiki.

> **This is an experiment.** Whippet is built with Claude Code out of curiosity, to see what AI can do. It is
> unfinished, unpublished and not for production use. This extension is not on the Marketplace.

## What is here

- `syntaxes/whip.tmLanguage.json`: the TextMate grammar, scope name `source.whip`. It embeds TypeScript
  (`source.ts`) for expressions and code sections, and CSS, SCSS, Sass or Less inside `@style`. The docs site
  highlights every example with this same file.
- `language-configuration.json`: `//` line comments, bracket matching and closing, and folding by indentation.
- `test/`: tokenization tests that run the grammar through Shiki (the same TextMate engine VS Code uses) and
  check the scopes of representative lines, and that every `.whip` file in the admin example and the docs site
  tokenizes without unrecognized lines.

## Try it

From the repository root:

```bash
code --extensionDevelopmentPath="$PWD/packages/vscode-whippet" .
```

## Not yet

This package is the grammar only. The full extension, with diagnostics from `whippet check`, completion, hover
and go to definition through a language server, is planned for milestone 8.

A TextMate grammar sees one line at a time, so two things are approximate:

- A text block (`p.`) is recognized when the element's attribute list fits on one line.
- It knows syntax, not types: props and local names look the same.

## Tests

```bash
bun test packages/vscode-whippet
```
