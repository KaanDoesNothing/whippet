# 0594: `whippet build` writes the toasts, shortcuts and helpers scripts

**Status:** accepted, 2026-12-30. Closes the production gaps of [0517](0517-helper-scripts-and-size.md),
[0519](0519-helpers-gaps.md) and [0530](0530-app-helpers-script.md).

## Problem

The toasts and shortcuts scripts (0517) were bundled with `Bun.build` from the package's source on the first
request, in production too, so a built server needed the sources and a bundler at runtime, and a static site had no
copy at all (0519). The app helpers script (0530) was written by the build only when a `.whip` template used a
helper, so a plain `<form data-autosave>` in a Markdown page was missed.

## Decision

- The build writes `_whippet/ui/toasts.js` when the config has `toasts: true`, and `_whippet/ui/shortcuts.js` when a
  template or Markdown source has `data-shortcut` (`sourceUsesShortcuts`). A false match only writes a file.
- The helpers check (`sourceUsesHelpers`) now reads Markdown sources as well as templates.
- `createHelperScripts` takes the plugin's `root` and `production`, and in production reads the built file when it
  exists, as the runtime, push and helpers assets do; otherwise it bundles from source, as before. The URL is the
  content hash of the code either way.
- `whippet build --static` copies the helpers and UI scripts to `<path>/helpers/<hash>.js` and `<path>/ui/<hash>.js`,
  and its check for missing browser files covers both folders.

## Tests

- `packages/whippet/test/cli/build.test.ts`: a project with `toasts: true`, a shortcut and a Markdown page with an
  autosaved form gets all three files and no runtime; a project with none gets none.
- `packages/whippet/test/helpers/client.test.ts`: a built script is served in production and bundled otherwise.
- `packages/whippet/test/deploy/static.test.ts`: a static site has every helper script its pages link.
