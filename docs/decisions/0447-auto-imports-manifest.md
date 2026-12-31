# 0447: `.whippet/auto-imports.json` for the tools that cannot read the config

**Status:** accepted, 2026-12-30. With [0445](0445-auto-imports-config.md) and [0446](0446-auto-import-injection.md).

`whippet.config.ts` is TypeScript that only an async import can read. The loader can await it; `whippet check`
(synchronous TypeScript program), the language server and the ESLint parser (synchronous `parseForESLint`) cannot.

- The loader (`projectAutoImports`, once per process and after each registration) and `whippet check` (before it
  builds the program) write `.whippet/auto-imports.json`: the folders with absolute paths, the helpers with resolved
  `from`, and the names. It is written only when its content changed, and removed when auto-imports are off.
- The config is imported for this only when its text mentions `autoImports`, so projects without the feature never
  import their config earlier than before.
- `whippet check` and the language server read the manifest of the nearest project above a file and rescan the
  folders at most once a second, so a new component is known almost at once; a change of the config itself is seen
  after the next `whippet dev` build or `whippet check`.
- The ESLint parser reads only `names` and declares them as globals of the file, so `no-undef` accepts them and a
  local declaration still shadows them. It does not depend on `whippet-lang` internals.
- The docs build writes the manifest of its auto-imports sample before type-checking the samples.
