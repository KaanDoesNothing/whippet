---
title: Layers
description: "extends in whippet.config.ts: build a project on top of a base project, sharing its config, layouts, pages, routes and public files, and replace any file by its path."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A layer is a folder shaped like a Whippet project that another project builds on. List it under `extends` in `whippet.config.ts`, as a path or an installed package name. The layer's config merges under the project's, and its pages, server routes, middleware, components and public files are served as if they were the project's, unless the project has a file at the same path: then the project's file wins.

::Snippet(file="examples/layers/whippet.config.ts")

The base layer of this example has the layout, a home page, an about page and `robots.txt`. Its config adds a tag to every page; it needs no `secret`, because only the project's is used:

::Snippet(file="examples/layers/base/whippet.config.ts")

The project has one page, `app/pages/about.whip`, which replaces the base's about page. The base's `_layout.whip` still wraps it:

::Snippet(file="examples/layers/app/pages/about.whip")

## How it works

`loadConfig` resolves the layers, merges them, then runs the [modules](/guides/modules). The same happens in `whippet dev`, `whippet build`, `whippet start` and `whippet check`.

- **Order.** Layers come base first and the project last; later ones win. Within `extends`, a later entry wins over an earlier one, and a layer's own `extends` come before it. A layer reached twice is used once, at its first place; a cycle stops startup.
- **Folders.** `app/pages`, `app/api`, `app/middleware`, `app/components` and `public` of every layer are merged by path. `app/pages/about.whip` of the project replaces the same file of a base, and a base's `_layout.whip` wraps the project's pages below it unless the project has its own. A layer's own `pages`, `api`, `middleware` or `public` option names its folders instead, relative to the layer.
- **Locales, content and tasks.** `app/locales`, `app/content` and `app/tasks` of every layer are used too. A catalog is merged key by key, the project's message winning; a content file or task of the project replaces the layer's at the same path.
- **`app/server.ts`.** The project's file is used; when it has none, the highest layer's is.
- **Development.** `whippet dev` watches the layer folders too, also outside the project.
- **Build.** `whippet build` puts the layers' files into `dist/` under `.whippet/layers/<n>/`, with their `public` folders, so `dist/` runs without the layer folders, as a container image or with `whippet build --compile`.
- **Checks.** `whippet check` checks the templates of the layers listed in `.whippet/layers.json`, which `dev`, `build` and `check` write.

## Options

| Option | Type | Default | Example |
| --- | --- | --- | --- |
| `extends` | `string \| string[]` | none | `["../base", "@acme/whippet-theme"]` |

A path starts with `.` or is absolute, and is relative to the config file. Anything else is a package name, resolved from the project like an import; the package's folder is the layer.

### How configs merge

| Value | Rule | Example |
| --- | --- | --- |
| Plain objects | Merged key by key, recursively; the project wins | `session: { maxAge: "8h" }` plus `session: { cookie }` |
| Arrays and everything else | Replaced as a whole by the later layer | `i18n.locales: ["en"]` replaces `["en", "de"]` |
| `head` | Added up, base first | a base's icon and the project's script |
| `modules` | Added up, base first; the later of two with one name runs | a base's analytics module |
| `pages`, `api`, `middleware`, `public` | Folders of every layer, merged by path | see above |
| `secret`, `context` | The project's own | |

## Security

A layer is code that runs with the app's rights, like a dependency: extend only layers you trust. Its config cannot replace the project's `secret`, because the project always sets its own.

## Limits

- A layer's `i18n.messages` or `content.dir` option is not read: the same folder name as the project's is looked for in each layer.
- `app/db/migrations` comes from the project only.
