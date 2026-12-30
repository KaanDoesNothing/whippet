# 0160: The `.md` loader and the `markdown` config option

**Status:** accepted, 2026-12-30. Integrates [0140](0140-markdown-compiler.md) with the loader of
[0031](0031-bun-loader.md) and the build of [0122](0122-build-output-and-start.md).

## Decision

- `whippetPlugin()` (runtime loader and `Bun.build` plugin, `whippet-lang/bun`) compiles `.md` files with
  `compileMarkdown`, exactly like `.whip` files: errors throw `WhippetCompileError` with code frames, warnings are
  printed, and the compiled TypeScript goes to Bun's `ts` loader. The runtime import of compiled Markdown resolves
  to the runtime next to the compiler, as for templates. Component ids strip `.md` as they strip `.whip`.
- **Config:** `markdown: { highlight?, allowHtml? }` in `whippet.config.ts` (so also a plugin option, per decision
  4 of 0004). `highlight(code, lang)` runs at compile time for `.md` files and `@markdown` blocks (0162).
  `allowHtml` applies to `.md` files; a collection's `allowHtml` (0163) overrides it for files in that folder.
- **How the loader gets the config:** `WhippetPluginOptions.settings` (the settings, or a function returning them).
  By default the loader imports `whippet.config.ts` from its `root` lazily, the first time a `.md` file or a
  template containing `@markdown` compiles, so templates without Markdown never import the config. Settings are
  read without the plugin's checks (`settingsOf` in `src/settings.ts`): compiling a file must not need a valid
  secret. Known limit: a config that itself imports a template with Markdown would wait for itself; the guide
  says to keep templates out of the config.
- **Types:** `whip-modules.d.ts` declares `*.md` modules: a default component without props, `frontmatter` and
  `headings`.
- **Build:** `whippet build` bundles every `.md` file under `app/` and under the content directory (default
  `app/content`, 0163) and writes their source as placeholders, as for templates, so routes and collections find
  them on disk. Markdown elsewhere (a README) is not part of the app. `whippet dev` reports compile errors of `.md`
  files under `app/` in the overlay before the app starts.
- **Package:** `whippet-lang/content` is a public entry (`src/content/index.ts`, also built by `build.ts`).

## Not done

`whippet types` and `whippet check` do not generate per-file types for `.md` imports; the wildcard declaration
types every Markdown module alike, which is exact apart from the value types of `frontmatter`.
