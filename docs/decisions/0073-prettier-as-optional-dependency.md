# 0073: Prettier as an optional dependency of `whippet fmt`

**Status:** accepted, 2026-12-30

## Decision

- `prettier-plugin-whippet` depends on `whippet-lang` (for the parser) and has `prettier@^3` as a peer dependency,
  like every Prettier plugin. Prettier is already a dev dependency of the repository (it formats the TypeScript).
- `whippet-lang` does **not** depend on Prettier or the plugin. `src/fmt.ts` (`whippet fmt`) loads both only when
  formatting is asked for, resolving them from the project directory first (as Prettier resolves plugins), then from
  wherever `whippet-lang` is installed. When either is missing it stops with exit code 2 and the install command:
  `bun add -d prettier prettier-plugin-whippet`.
- The import specifiers are variables, so bundling `whippet-lang` never tries to include them.
- `whippet fmt` uses the project's Prettier config for each file (`resolveConfig`), with the `whippet` parser and the
  plugin forced. It does not read `.prettierignore`; it skips `node_modules`, `dist`, `coverage` and hidden folders.
- After formatting, `whippet fmt` parses the output again and refuses to write it if it has errors, so a formatter
  bug cannot damage a file.

## Why

Rendering templates must not pull in a formatter. Making Prettier a hard dependency would add several megabytes to
every install that only renders pages. Loading from the project keeps one Prettier version per project, the one its
other files are formatted with.

## Consequences for the repository

With Bun's isolated installs, a workspace package is only linked into the packages that depend on it, so the plugin
is not resolvable from the repository root until the root lists it (`"prettier-plugin-whippet": "workspace:*"` in
`devDependencies`). The tests load the formatter from the plugin's own package directory instead.
