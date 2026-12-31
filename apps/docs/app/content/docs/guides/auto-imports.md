---
title: Auto-imports
description: "autoImports: use components and helpers in templates without @import, with the same types and error positions."
imports:
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

Templates import what they use with `@import`. With `autoImports` in `whippet.config.ts`, components in the folders you list and the helpers you name can be used without it. Off by default: explicit imports stay the clearest way to say where a name comes from.

::Snippet(file="auto-imports/whippet.config.ts")

::Sample(name="auto-imports/app/pages/index")

`Card` comes from `app/components/Card.whip`, `FormField` from `app/components/forms/Field.whip` with the `Form` prefix, and `money` and `shortDate` from `app/format.ts`. The sample project's test renders this page, and `whippet check` type-checks it, in the docs' own test run.

## How it works

The compiler stays pure: it never looks for files. Before a template compiles, the `.whip` loader reads which names it uses without declaring them, from the same scope analysis `whippet check` uses. For each one in the auto-import table it adds an `@import` line in front of the source, compiles, and moves every error position back, so messages point at the file as you wrote it.

- A name the file declares itself (an `@import`, a prop, a `@let`, a local component, a parameter) is never auto-imported. Explicit code always wins.
- A component never imports itself, even when its own name appears in it.
- Only names the template uses are imported, so an unused component costs nothing.
- Two components or helpers with the same name stop the build: `whippet: autoImports: Card comes from both … and …. Rename one, or import it explicitly with @import.`

`whippet dev`, the loader and `whippet check` write the resolved table to `.whippet/auto-imports.json`. The language server and the ESLint parser read it, so hover, go to definition, types and `no-undef` know the names too.

Layers and modules add component folders too (`addComponentsDir`, and each layer's `app/components`). They count once the config has `autoImports`, even `autoImports: {}`, so a project never gets names it did not ask for.

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `components` | list of folders, or `{ dir, prefix }` | none | `["app/components"]` |
| `helpers` | list of `{ from, names }` | none | `[{ from: "./app/format", names: ["money"] }]` |

- `components` folders are relative to the project root and searched recursively. Only `.whip` files whose names start with a capital letter count. `prefix` (a capitalized word) is put before every name in that folder.
- `helpers[].from` is a path relative to the project root, or a package name such as `whippet-lang/i18n`. `names` lists named exports.

## Limits

- Markdown files (`.md`) do not get auto-imports; import components in their frontmatter as before.
- A new component file is known to the loader at the next `whippet dev` rebuild, and to the editor within a second. A change to `autoImports` itself reaches the editor after the next `whippet dev` build or `whippet check`.
- Browser code (`@client`) cannot call auto-imported helpers, as with imported ones: they run on the server.
