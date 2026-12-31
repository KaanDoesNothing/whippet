# 0520: Where the UI kit lives and how it is imported

**Status:** accepted, 2026-12-30. Item 1 of [0016](0016-ui-kit-and-app-helpers.md).

## Decision

- **Inside `whippet-lang`**, under `src/ui/`: `components/` (the public `.whip` components), `parts/` (pieces the
  public ones use, such as the tab row) and `styles/` (one plain stylesheet per component plus `tokens.css`). A
  separate package would need its own version, build and docs for thirteen template files that depend on exactly
  this compiler and runtime. No new dependency.
- **Imported by path**, one component per line: `@import Tabs from "whippet-lang/ui/Tabs.whip"`, through the
  package export `"./ui/*.whip": "./src/ui/components/*.whip"`. A TypeScript index re-exporting the components
  (`@import { Tabs } from "whippet-lang/ui"`) was tried first and rejected: the style graph (0151) and the client
  bundles (0271) follow `.whip` imports, so components imported through a `.ts` module sent neither their styles
  nor their browser code.
- **`whippet-lang/ui`** is the entry point of the area and exports one thing, the `ui` module (0430), which adds
  `components/` as a components folder (0436). With `autoImports` on and `modules: [ui]`, templates call
  `Tabs(...)` without an `@import`. `parts/` is not added, so internal pieces never become auto-imports.
- **Ids.** A component id is its project-relative path (0003), but the kit lives in the package, outside the
  project (and, in this repository, outside every example through the workspace link). `projectPath` therefore
  gives every file under `src/ui/` the path `whippet-lang/ui/<path>`, wherever the package is installed, before it
  looks at the project root. Ids stay stable between machines, projects and builds.
- **Typed props.** `whippet check` resolved only relative `.whip` imports to their shadows; a package path fell
  back to the open `*.whip` declaration. It now resolves a bare `.whip` specifier through the package's `exports`
  (`createRequire(...).resolve`, which works in Bun and Node, so the language server keeps working) and types the
  call like any local component. Tested with a project that links the package as a real install would.

## Consequences

- Only the components a page renders reach that page's client bundle and stylesheet, so the browser code is
  loaded per component (0016's "lazy-loaded per component"): a page with a Tabs and no DataTable sends the tab row's
  few functions and `tabs.css`, nothing else. Nothing is added to the runtime, so its size budget (0365) is
  untouched.
- `whippet build` and the Vite plugin go through `projectPath` too, so they give the kit the same ids.
