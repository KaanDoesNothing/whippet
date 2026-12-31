# 0483: `whippet build` carries `app/db/migrations`

**Status:** accepted, 2026-12-30. Closes item 3 of [0459](0459-gaps-after-forms-and-data.md).

## Decision

- `whippet build` copies `app/db/migrations` into the output as it is. Copying, rather than bundling, keeps each
  file's bytes, so the checksums recorded in `_whippet_migrations` still match and no migration looks edited.
- `serveBuilt` sets `WHIPPET_BUILT_ROOT` to the output folder (the extracted copy inside a `--compile` executable,
  which embeds `dist/` whole). `defineDatabase` resolves its migrations folder on first use: a relative folder whose
  copy exists under that root is read from there; otherwise from the working directory as before, and always from an
  explicit `root`. It is lazy because the bundle imports the app's modules before `serveBuilt` runs.
- A TypeScript migration runs from the copy through Bun's `require`, so type imports are fine but imports of the
  project's other files are not; the database guide says so.

Layers: `defineDatabase` reads one folder, the project's, in development too, so only the project's folder is
copied. Migrations contributed by layers would need several folders in one order, which is left open.

## Tests

`packages/whippet/test/db/build.test.ts`: the copy in `dist/`, a built server started from another folder that
applies a SQL and a TypeScript migration, and the resolution rules. The executable embeds `dist/` unchanged
([0301](0301-embedded-files-at-runtime.md)), so it was not built again here.
