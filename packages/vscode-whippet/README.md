# vscode-whippet

The VS Code extension for [Whippet](../../README.md) (`.whip`) templates: highlighting, and a language server with
diagnostics, types on hover, go to definition, completion and formatting. The TextMate grammar also works in any
other tool that reads TextMate grammars, such as Shiki.

> **This is an experiment.** Whippet is built with Claude Code out of curiosity, to see what AI can do. It is
> unfinished, unpublished and not for production use. This extension is not on the Marketplace, and the
> repository never packages or publishes it.

## What is here

- `syntaxes/whip.tmLanguage.json`: the TextMate grammar, scope name `source.whip`. It embeds TypeScript
  (`source.ts`) for expressions and code sections, and CSS, SCSS, Sass or Less inside `@style`. The docs site
  highlights every example with this same file.
- `language-configuration.json`: `//` line comments, bracket matching and closing, and folding by indentation.
- `src/extension.ts`: the client. VS Code loads it and it starts the server over stdio.
- `src/server/`: the language server (decisions 0230 to 0237 in `docs/decisions/`).
  - `workspace.ts`: open documents over the disk, one incremental TypeScript `LanguageService` per project, and
    the shadow TypeScript of every `.whip` file, rebuilt when its version changes.
  - `types.ts`, `hover.ts`, `definition.ts`, `completion.ts` (with `context.ts` and `html.ts`), `format.ts`: the
    features. Positions map into the shadow with `mapSourceOffset` (`whippet-lang`'s `check/lsp-map.ts`) and
    back with `mapShadowRange`.
  - `server.ts` wires them to a protocol connection; `main.ts` runs it over stdio.
- `build.ts`: bundles `dist/extension.cjs` and `dist/server.mjs` with Bun, and copies TypeScript's library files
  and oxc-parser's native binding next to them.
- `test/`: grammar tests through Shiki, language server tests over the protocol, and a test that runs the built
  server with Node.

## Features

- **Diagnostics**: parse and analysis errors at once, type errors after `whippet.typeCheckDelay` ms (250 by
  default), exactly as `whippet check` reports them. Codes link to `<whippet.docsUrl>/errors/whipnnnn`; the default
  `http://localhost:4321` is the docs site that `bun run docs:dev` serves.
- **Hover**: the type of an expression, of a prop in `@props`, and of a prop passed to a component.
- **Go to definition**: components, imports, props of a component call, local components, loop variables.
- **Completion**: directives, elements and components in scope, HTML attributes and `on:` events, the props of a
  component call, `@server`/`@route` keywords, and TypeScript inside expressions (including `t.` schemas).
- **Formatting**: Prettier with `prettier-plugin-whippet`, using the project's Prettier config.

## Try it

From the repository root:

```bash
bun run --filter vscode-whippet build
code --extensionDevelopmentPath="$PWD/packages/vscode-whippet" .
```

`dist/` runs on the platform it was built on (oxc-parser has a native binding). Packaging would be
`vsce package --no-dependencies` after a build; it is not part of any script.

## Limits

- A TextMate grammar sees one line at a time: a text block (`p.`) is recognized when the element's attribute list
  fits on one line.
- The server reads `.ts` files from disk, so unsaved changes in a `.ts` file reach templates when saved.
- `@style` and `@markdown` errors come from compiling, not from the editor.

## Tests

```bash
bun test packages/vscode-whippet
```
