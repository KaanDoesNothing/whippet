# 0235: Formatting in the editor

**Status:** accepted, 2026-12-30. Builds on 0070 and 0073.

## Decision

- "Format Document" runs Prettier with `prettier-plugin-whippet`, both bundled into the server, with the project's
  Prettier config (`resolveConfig` for the file, `.editorconfig` included) and the `whippet` parser forced, like
  `whippet fmt`.
- The editor's tab settings are ignored: Whippet's indentation is two spaces by definition (decision 0070), and a
  tab would be WHIP1001.
- A file with parse errors is not formatted, and output that no longer parses is discarded (decision 0073). The
  edit replaces the whole document, or there is no edit when nothing changes.

## Why bundled, unlike `whippet fmt`

`whippet fmt` loads the project's Prettier so a project formats with one version (decision 0073). An editor
extension must also work in a folder that has not installed either package, and loading code from the workspace
needs VS Code's workspace trust handling. Prettier's output for `.whip` files depends on the plugin far more than on
Prettier, and both versions live in this repository, so the bundled pair matches `whippet fmt` here. If they drift
for real projects, loading the project's copies first is a contained change in `format.ts`.
