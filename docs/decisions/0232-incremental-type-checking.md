# 0232: Incremental type checking in the editor

**Status:** accepted, 2026-12-30. Implements the alternative decision 0053 left for the editor.

## Decision

- **One `ts.LanguageService` per TypeScript project:** the `tsconfig.json` nearest to the `.whip` file, loaded with
  `loadProject` exactly as `whippet check` does, or the file's folder with strict defaults when there is none. All
  services share one `DocumentRegistry`, so TypeScript's library files are parsed once.
- **Versions.** An open document's version is the editor's version. A file on disk has a counter that a file
  watcher event bumps. The service host reports these, so TypeScript reuses every unchanged source file and only
  re-checks what changed. Each `.whip` file's shadow is cached under the same version and rebuilt only when it
  moves on.
- **Shadows** are the in-memory modules `<file>.whip.ts`, and relative `.whip` imports resolve to them, as in
  `whippet check`: an importer sees the props of the template as it is in the editor, saved or not.
- **Module resolution is cached** per service (`createModuleResolutionCache`). Without it, opening a file
  re-resolved the imports of every declaration file in the program (more than 500 with Elysia), about 1.5 s on the
  test machine; with it, about 0.2 s.
- **`whippet-lang` fallback.** When a project cannot resolve `whippet-lang` (a template outside any package), it is
  resolved from the server's own location, and a shadow's other imports (`elysia`) from there, as `whippet check`
  does from its package.
- **Debounced, version-keyed publishing.** Edits schedule one pass `whippet.typeCheckDelay` ms (default 250) after
  the last change. The pass checks every open document, yielding between files; a document whose version changed
  while the pass ran is skipped (its result would be stale) and the next pass covers it. Checking every open file,
  not only the edited one, is what updates an importer when the template it uses changes.
- A created or deleted file, or a changed `tsconfig.json` or `package.json`, reloads the projects, since their file
  lists come from the config.

## Limits

- A `.whip` file with no `tsconfig.json` above it makes its folder the project, and `loadProject` lists the `.whip`
  files under that folder. Opening a stray template in a very large folder is slow the first time.
- `.ts` files are read from disk: unsaved changes in an open `.ts` file reach `.whip` diagnostics when saved.
