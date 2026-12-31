---
title: whippet ui
description: "whippet ui init, add and list: set a project up for the shadcn/ui port, copy components with what they need, and read registries in shadcn/ui's JSON format."
imports:
  Callout: ../../../components/Callout.whip
---

`whippet ui` sets a project up for the port and copies components into it, as shadcn/ui's CLI does. The copied files are yours: edit them, and `whippet ui add` will not overwrite your changes.

```sh
whippet ui init
whippet ui add button card dialog
whippet ui list
```

## How it works

### init

- Writes the theme into the Tailwind input: it creates `app/tailwind.css`, or adds the imports and the variables to the file that `tailwind: { input }` names. A file that has the theme already is left alone. See [theming](/shadcn/theming).
- Turns on `tailwind: { input: "app/tailwind.css" }` and `colorMode: true` in `whippet.config.ts` when they are missing (or when `tailwind` is `true`), and prints each change. When it cannot edit the config safely, it prints the lines to add.
- Writes `whippet-ui.json`, in the shape of shadcn/ui's `components.json`, with the style, the stylesheet, the base color and the components folder. `--force` replaces an existing one.
- Prints the Tailwind packages the project still needs, such as `bun add -d tailwindcss @tailwindcss/postcss postcss`.

### add

- Resolves the components you name and the components they need (`registryDependencies`), and prints every file it will write before writing.
- Writes them to `app/components/ui/` (`aliases.ui` in `whippet-ui.json`), with `LICENSE.md`, the shadcn/ui and Lucide licence notices.
- A file that exists with the same content is left alone. One that you changed is a conflict: nothing is written unless you pass `--overwrite`.
- `--all` adds every component.
- An item's `cssVars` and `css` (shadcn/ui's registry fields) are merged into your stylesheet (`tailwind.css` in `whippet-ui.json`): variables it lacks go into its `:root`, `.dark` and `@theme inline` blocks, and the ones you set stay yours ([decision 0679](/contributing/decisions)).

### list

Prints every component of the registry with its description, and marks the ones already added.

## Options

| Option | Commands | Default | Example |
| ------ | -------- | ------- | ------- |
| `--base-color <name>` | `init` | `neutral` | `--base-color zinc` |
| `--css <path>` | `init` | `app/tailwind.css`, or the config's input | `--css app/styles.css` |
| `--force` | `init` | off | `--force` |
| `--all` | `add` | off | `whippet ui add --all` |
| `--overwrite` | `add` | off | `--overwrite` |
| `--yes` | `add` | off | `--registry https://... --yes` |
| `--registry <url>` | `add`, `list` | the built-in registry | `--registry https://ui.example.com/r` |
| `--root <dir>` | all | the current folder | `--root apps/web` |

`whippet-ui.json` may set `registry` to use another registry by default.

## Registries

A registry uses [shadcn/ui's registry format](https://ui.shadcn.com/docs/registry): `registry.json` lists the items, and each item is `<name>.json` with its files' `content`. `--registry https://ui.example.com/r` reads `https://ui.example.com/r/<name>.json`; a URL with `{name}` in it is used as a template, as shadcn/ui's `registries` entries are. The built-in registry is `packages/whippet/src/ui/shadcn/registry.json` in the repository, which is a good start for your own.

## Security

Copied files become code of your app, so `add` is careful with registries other than the built-in one:

- **HTTPS only**, and redirects are refused, so the host you named is the host that answers.
- **Limits:** 1 MB per document, 256 kB per file, 50 files per item, 100 items per run, 10 seconds per request.
- **Paths:** every target must be a relative path inside the components folder (`@ui/Name.whip`), with no `..`, and one of `.whip`, `.ts`, `.css`, `.md` or `.json`.
- **You read first:** files from a remote registry are listed, and written only when you run the command again with `--yes`.
- Dependencies on other registries' URLs are not followed, and npm packages an item needs are printed for you to install, never installed.

## Limits

- The registry's `cssVars`, `css`, `envVars` and `tailwind` fields are not applied; only files and dependencies are.
- Items of type `registry:block` or `registry:page` are written to the components folder like any other.
