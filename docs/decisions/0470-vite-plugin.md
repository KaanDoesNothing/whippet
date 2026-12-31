# 0470: `whippet-lang/vite`, the Vite plugin

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

`whippetPlugin()` from `whippet-lang/vite` is a Vite plugin for `.whip` and `.md` files, built against **Vite 8.4.6**
(the latest stable major on 2026-12-30; Vite 8 builds with Rolldown and has the Environment API). It uses the current
plugin API: hook filters (`{ filter, handler }`) on `resolveId` and `load`, `this.environment`, and the
per-environment `hotUpdate` hook instead of `handleHotUpdate`.

- **One loader.** The steps the Bun plugin ran around the pure compiler (auto-imports, the config's highlighter, the
  style preprocessors for `@style`) moved to `src/compile-file.ts`, which both plugins call. A template compiles to
  the same module in both tools.
- **Types are stripped by Bun.** Compiled code is TypeScript ([0020](0020-compiled-output-is-typescript.md)). The
  plugin strips it with `Bun.Transpiler`, as the Bun loader's `loader: "ts"` does, rather than with Vite's Oxc
  transform, so both tools run the same JavaScript. Vite runs under `bun --bun vite`, so Bun is always there.
- **Client modules.** `<file>.whip?whippet-client` is a template's client module
  ([0260](0260-client-state-contract.md)), or `export default null`. `virtual:whippet/client` imports the browser
  runtime and registers every template's client module under its component id, found with `import.meta.glob` (option
  `client`, by default every `.whip` file outside `node_modules`).
- **Stylesheets** a template imports load as `stylesheet(id, css)` modules, as under Bun
  ([0151](0151-styles-in-compiled-modules.md)). Their id is `\0whippet-stylesheet:<path>.js`: it ends in `.js`, so
  Vite's own CSS plugin never treats the generated module as CSS.
- Images imported from templates are left to Vite (its URL strings). Making them Whippet asset values would need the
  asset server of the Elysia plugin, which a Vite app does not have.
