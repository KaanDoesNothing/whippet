---
title: Editor and highlighting
description: Syntax highlighting for .whip files in VS Code, Shiki and other TextMate editors.
imports:
  Callout: ../../../components/Callout.whip
  GrammarScopes: ../../../components/GrammarScopes.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

Whippet has a VS Code extension with a language server, and a TextMate grammar for .whip files. The grammar is the one that highlights every example on this site, so the site and your editor color templates the same way.

::Sample(name="tooling/highlighted")

## VS Code

::Callout(title="Not published" tone="warning")
  The extension is not on the Marketplace, and the repository never packages it. Build it and load it from a checkout of the repository.

Build the extension, then start VS Code with it:

::Snippet(file="tooling/vscode.sh")

Besides highlighting, it gives .whip files `//` comment toggling, bracket matching and closing, and folding by indentation.

## Language server

The extension starts the Whippet language server, a Node program that VS Code runs for you. It reads your project the way [whippet check](/tooling/check) does: the nearest `tsconfig.json`, with every .whip file as TypeScript in memory. Unsaved edits count, so a template that imports another sees its props as they are in the editor.

- **Diagnostics** as you type: parse and analysis errors at once, type errors a moment after you stop typing. Each shows its `WHIPnnnn` code, which links to the code's page in these docs.
- **Hover** shows the type of an expression, of a prop in `@props`, and of a prop passed to a component.
- **Go to definition** goes from a component to its template, from a prop in a call such as `StatTile(label="Revenue")` to its line in `@props`, from a loop variable to its `@for`, and from an import to the imported file.
- **Completion** offers directives after `@`, elements and the components in scope at the start of a line, attributes and `on:` events inside an element's parentheses, the props a component call has not passed yet, `state`, `load` and `action` in `@server`, and TypeScript's own suggestions inside expressions, including `t.` schemas.
- **Format Document** runs the same formatter as [whippet fmt](/tooling/format), with your Prettier config. A file with errors is left as it is.

Settings:

- `whippet.docsUrl`: where error codes link to. The default, `http://localhost:4321`, is this site served by `bun run docs:dev` from a checkout.
- `whippet.typeCheckDelay`: milliseconds to wait after the last edit before type-checking, 250 by default.
- `whippet.trace.server`: log the messages between VS Code and the server, for debugging.

## What it highlights

- Sections: `@import`, `@props`, `@route`, `@server` and `@client` as TypeScript, with `guard`, `state`, `load` and `action` marked; `@style` as CSS, SCSS, Sass or Less.
- Directives such as `@if`, `@for`, `@match`, `@let`, `@html` and `@component`, with their expressions as TypeScript.
- Elements, `.class` and `#id` shorthand, and components.
- Attributes, including `on:event.modifiers`, `bind:`, `show`, `.class` toggles, `style:prop` and spreads.
- `{expr}` as TypeScript, in text and in quoted attributes.
- Text after an element, `|` text lines, `p.` text blocks and literal HTML in text.
- `//` comments.

## Other editors and tools

Any tool that reads TextMate grammars can use `packages/vscode-whippet/syntaxes/whip.tmLanguage.json`. Its scope name is `source.whip`. It embeds `source.ts`, `source.css`, `source.css.scss`, `source.sass` and `source.css.less`, so load those grammars too. With Shiki:

::Snippet(file="tooling/shiki.ts")

## Scopes for theme authors

Besides the TypeScript, CSS and HTML scopes it borrows, the grammar uses these. The list is read from the grammar when the site is built.

::GrammarScopes

## Limits

- A TextMate grammar sees one line at a time. A text block whose element has an attribute list over several lines, such as `p(` on one line and `).` on another, is not recognised, so its text is coloured as markup.
- The grammar knows the syntax, not the types. A prop and a local name look the same; hover tells them apart.
- The language server reads .ts files from disk, so an unsaved change in a .ts file reaches your templates when you save it.
- Errors in `@style` sections and `@markdown` blocks are reported when the file compiles, not yet in the editor.
