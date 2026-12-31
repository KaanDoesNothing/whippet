---
title: Architecture
description: "How the repository is laid out, and the path a template takes from source text to HTML in the browser."
imports:
  Callout: ../../../components/Callout.whip
---

Whippet is one package, `whippet-lang`, plus tools around it. This page follows a template from the file to the browser, naming the module at each step.

## The repository

| Folder | What it holds |
| --- | --- |
| `packages/whippet` | The language and framework, published as `whippet-lang` |
| `packages/eslint-plugin-whippet` | The ESLint parser and rules |
| `packages/prettier-plugin-whippet` | The formatter behind `whippet fmt` |
| `packages/vscode-whippet` | The editor extension and language server |
| `packages/create-whippet` | The project starter and its templates |
| `packages/whippet-lang-oauth` | Sign-in with OAuth providers |
| `apps/docs` | This site, a Whippet project |
| `apps/playground` | The [playground](/playground), a Whippet app |
| `examples/` | Example apps; each is type-checked and tested in CI |
| `docs/` | The design brief, milestone plans and [decision records](/contributing/decisions) |
| `bench/` | Benchmarks and their baseline |

## From source to module: the compiler

`packages/whippet/src/compiler` is pure: source text in, code and diagnostics out. It reads no files and keeps no global state.

1. **`lexer.ts`** splits the file into lines with their indentation.
2. **`parser.ts`** and `parse/` build the syntax tree of `ast.ts`, and report tabs, odd indentation and other layout errors. The tree is plain data with a `span` on every node. The parser recovers from errors, so one run reports several.
3. **`ts.ts`** is the only module that imports `oxc-parser`. Every expression, type and statement embedded in a template is parsed there, with positions mapped back to the file.
4. **`analyze.ts`** does scope analysis and decides where code runs: server, browser or both. It reports errors such as client state in `@if` ([WHIP3015](/errors/whip3015)).
5. **`codegen.ts`** and `codegen/` write the server module: one `render` function that builds a string. `live/` adds the live definition and `client/` the browser module.
6. **`style/`** scopes `@style` CSS, and **`markdown/`** renders `@markdown` blocks and `.md` files.
7. **`index.ts`** ties it together as `compile(source, options)`.

Every diagnostic has a code from `diagnostics.ts`, a span and, where possible, a suggestion. **`shadow.ts`** writes a TypeScript file per template so that `whippet check`, the ESLint parser and the editor see real types.

## From module to HTML: the server

- **`bun.ts`** is the Bun loader and `Bun.build` plugin: it compiles `.whip` imports, runs style preprocessors and collects client modules.
- **`server/`** holds the runtime that generated code imports as `$w`: escaping by context, attributes, components and slots, the head.
- **`elysia.ts`** is the plugin: context, sessions, security headers, the cross-site check, file routes from `router/`, and the action endpoint from `live/`.
- **`live/`** signs and checks snapshots, applies bindings, runs actions and renders the answer. Read [one click](/concepts/one-click) for the order of the checks.
- **`app.ts`** and **`cli/`** make a folder into an app: `whippet dev`, `build`, `start` and the rest.

## In the browser

`client/` is the browser runtime: it binds handlers, sends actions, morphs answers into the page, and runs `@client` functions. It has no dependencies. `signals.ts` is its reactivity: signals, computed values, effects and a deep reactive proxy for client state and stores. `morph.ts` patches the page into the server's new HTML, matching elements by `data-w-key` and `id` so focus, typed text and open dialogs survive. The core every live page loads is about 10 kB gzipped. Code only some pages use (modal dialogs, uploads, the error notice, keeping focus and scroll across an update, the `colorMode` and `clock` stores) is in small lazy chunks listed in `chunks.ts`, fetched from next to the core when a page first needs them, and preloaded by `@whippetHead` when the page's HTML shows it will. Nothing in the runtime evaluates strings, so it runs under a policy without `'unsafe-eval'`. A page that needs none of this loads no script.

::Callout(title="Where to start reading" tone="tip")
  `compiler/index.ts`, then `compiler/ast.ts`. The tree is the contract between the parser, code generation, the formatter, the ESLint parser and the editor.
