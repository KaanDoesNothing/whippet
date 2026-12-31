---
title: Modules
description: "defineModule(): reusable code that adds pages, server routes, middleware, head tags, Elysia plugins and build hooks to a project at startup."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A module is a function that runs once when the project starts, before the app is created, and extends it: it can add pages, server routes, middleware, static files, tags in every page's head, Elysia plugins and build hooks. You list modules in `whippet.config.ts` under `modules`, in the order they run. A module is a file in your project or a package you import.

::Snippet(file="examples/layers/whippet.config.ts")

This is the module the config lists. It puts a script on every page and adds the server route the script reports to:

::Snippet(file="examples/layers/modules/analytics.ts")

## How it works

`loadConfig` and `createApp` from `whippet-lang/app` apply the modules, so they run in `whippet dev`, `whippet build` and `whippet start` alike. Each module's `setup(options, whippet)` runs in the order of `modules`, and may be `async`. What it adds is collected, then the app is created with all of it: module pages and routes sit under the project's own, so a project file with the same path wins; module middleware runs before the project's; module plugins are applied right after the Whippet plugin, so their routes receive `session` and `whippet`, then `app/server.ts` is applied.

An entry of `modules` is one of:

- a module, `analytics`, or a module with options, `analytics({ id: "site-1" })`;
- the path of a file whose default export is a module, `"./modules/analytics.ts"`, alone or with options, `["./modules/analytics.ts", { id: "site-1" }]`. Paths start with `./` or `../` and are relative to the config file. A package is imported in the config instead of named by a string.

Two entries with the same `meta.name` run once: the later one wins. If a module throws, startup stops with `whippet: modules: <name>: setup failed: <reason>.`

## Writing a module

`defineModule` from `whippet-lang/modules` takes a name, optional defaults and `setup`. It returns the module, frozen, and callable with options. This one also augments `ModuleConfig`, so `defineConfig` accepts its config key:

::Snippet(file="framework/modules/analytics.ts")

A module's options are its `defaults`, then the config key named by `meta.configKey`, then the options it was given in `modules`; later ones win, and plain objects merge key by key. Here the `analytics` key sets the id, and `whippet-lang-oauth` runs as a module too:

::Snippet(file="framework/modules/config.ts")

Give your module's own files as absolute paths, from `import.meta.dir`. Relative paths are relative to the project.

`oauthModule()` from `whippet-lang-oauth` mounts the same routes as `oauth()` in `app/server.ts`, with the config's `secret` when you leave it out.

## Options

The second argument of `setup`, `whippet`, has:

| Member | What it does | Example |
| --- | --- | --- |
| `root`, `dev`, `layers` | The project folder, `true` under `whippet dev`, and the layer folders, base first | `whippet.dev` |
| `config` | The config so far: layers merged, earlier modules applied | `whippet.config.secret` |
| `extendConfig(patch)` | Adds defaults; the project's own values win. A function `(config) => config` has the last word | `extendConfig({ session: {} })` |
| `addPagesDir(dir)` | A folder named `pages`; its files become routes | `addPagesDir(join(dir, "pages"))` |
| `addPage({ path, file })` | One page at a route | `{ path: "/admin/stats", file }` |
| `addApiRoute({ path, file })` | One server route under `/api` | `{ path: "/api/beacon", file }` |
| `addMiddleware(file)` | A global middleware file | `addMiddleware(join(dir, "log.ts"))` |
| `addPublicDir(dir)` | A folder of static files | `addPublicDir(join(dir, "public"))` |
| `addPlugin(plugin)` | An Elysia instance, or `(app) => app`, like `app/server.ts` | `addPlugin(new Elysia().get(...))` |
| `addHead({ meta, link, script })` | Tags for every page's `@whippetHead` | `{ script: [{ src: "/a.js", defer: true }] }` |
| `addComponentsDir(dir, { prefix })` | A components folder for auto-imports | `addComponentsDir(join(dir, "ui"))` |
| `addTemplate({ filename, contents })` | A file under `.whippet/`, written after every module ran; returns its path | `{ filename: "x/id.txt", contents: "1" }` |
| `addTypes(declarations)` | Declarations for `.whippet/modules.d.ts`, which `whippet check` reads | `addTypes("declare const x: string;")` |
| `hook(name, fn)` | A hook, below | `hook("build:done", ...)` |

There is no `addLayout`: a layout is a `_layout.whip` file in a pages folder, so a module adds one with `addPagesDir`.

### Hooks

| Hook | Receives | When |
| --- | --- | --- |
| `modules:done` | the final config | after every module ran |
| `app:created` | the app | after the module plugins, before `app/server.ts` |
| `build:before` | `{ root, outdir }` | before `whippet build` bundles |
| `build:done` | `{ root, outdir }` | after `whippet build` wrote its output |
| `prerender:routes` | `{ paths }` | before prerendering; add or remove paths |

The project config's own `head` option takes the same tags as `addHead`.

## Security

- **Head tags are CSP-safe.** `addHead` and `head` accept `<meta>`, `<link>` and `<script src>` only: no inline code, no event handler attributes, and only site paths or `https:` URLs (`http:` for `localhost`). Anything else stops startup with `whippet: head: <tag>: <problem>.` A script from another origin still needs that origin in your Content-Security-Policy.
- **Modules run with the app's rights.** A module is code you run at startup: install only modules you trust, as with any dependency.
- **The `whippet()` plugin alone does not run modules.** An existing Elysia app that passes `modules` or `extends` to `whippet()` gets an error telling it to use `createApp`.

## Limits

- In a build, module code is bundled, so `import.meta.dir` points at the bundle. `whippet build` records the files each module named, in order, and the built app uses them: a module's `setup` must name the same files in the same order every time.
- A module file outside the project and its layers cannot be built; keep it in the project or import the module in the config.
- `render:html`, a hook that rewrites every page's HTML, is not offered: HTML is streamed and compressed, and head tags or a plugin cover the uses.
