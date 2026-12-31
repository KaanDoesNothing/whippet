# 0476: Vite as the asset pipeline of `whippet build`

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

`vite: true | { config }` in `whippet.config.ts`, a key of the plugin's options like `tailwind`. `true` lets Vite
find `vite.config.*`; `config` names the file relative to the root. Anything else is refused with
`whippet: vite: expected true, false or { config: string }. ...`. The type lives in `src/vite/option.ts`, which never
imports Vite, so reading a config never loads it.

`whippet build` makes its browser scripts through a `BrowserScripts` value (`src/client/scripts.ts`): the runtime, the
push script, the navigation script and each page's client bundle. `bunScripts` is the existing `Bun.build` path;
`viteScripts` (`src/vite/scripts.ts`) runs `vite build` with `write: false`, the project's Vite config and plugins,
one entry, `codeSplitting: false`, minified, `target: "esnext"`. A page bundle's entry and modules are virtual
modules, the runtime import stays external and verbatim (`../runtime/<hash>.js`), and a client module's own imports
resolve from its template's folder, as under Bun. `extractClient` takes the bundle function as an option.

Page stylesheets, images and fonts are still made by Whippet: they are references Whippet names, serves and writes
into server-rendered HTML, and Vite would only add a second hash scheme.

The parity test builds a copy of `examples/site` both ways and compares the HTML of every route, with hashed file
names, signed live snapshots and tokens masked, and checks that both builds wrote the same set of scripts with
different code. Without `vite` installed the build stops with `whippet: vite: Vite is not installed. ...`.
