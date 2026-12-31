# 0432: What a module can do

**Status:** accepted, 2026-12-30.

`setup(options, whippet)` receives a `ModuleHost`: `root`, `dev`, `layers`, `config` (read only), and
`extendConfig`, `addPagesDir`, `addPage`, `addApiRoute`, `addMiddleware`, `addPublicDir`, `addPlugin`, `addHead`
(0434), `addComponentsDir` (0436), `addTemplate`, `addTypes` (0438) and `hook` (0435). Plain verbs, as the
conventions ask.

- **Priority:** module folders sit **under** the layers and the project, so the project's file at the same path
  wins. Module middleware runs **before** the project's.
- **`extendConfig(patch)`** adds defaults: the project's own values win. The function form `(config) => config` has
  the last word, for the rare module that must override.
- **`addPlugin`** takes what `app/server.ts` takes (0121): an Elysia instance or `(app) => app`. Plugins apply right
  after the Whippet plugin, in module order, so their routes see `session`; then `app:created` runs, then
  `app/server.ts` is applied.
- **Relative paths** are relative to the project root; a module names its own files from `import.meta.dir`.
- **`addTemplate({ filename, contents })`** writes under `.whippet/` after every module ran; `..` and absolute names
  are refused.
- **No `addLayout`.** Layouts are `_layout.whip` files in a pages folder (0112), which `addPagesDir` covers. A second
  way would need its own rules for which pages it wraps.
- **`addPublicDir`** was added to the first list: a script given to `addHead` has to be served from somewhere, and
  0434 forbids inline code.
