# 0484: Layers contribute locales, content and tasks; their pages count in builds

**Status:** accepted, 2026-12-30. Closes the gaps of [0433](0433-layers.md).

## Decision

`layeredDirs(root, dir)` (`src/modules/layer-dirs.ts`) gives a project folder and the same folder in each layer,
lowest priority first and the project last, from the resolved project's layer list (which a build's output reads
from its manifest, so it works in `dist/` and the executable).

- **`app/locales`:** `catalogLoader` takes several folders; a locale's catalogs merge key by key, the later folder's
  message winning, so a project overrides single messages of a base.
- **`app/content`:** `loadCollection` takes several content folders; a file at the same path in a later folder
  replaces the earlier one, so a project replaces a base's entry by writing the same file.
- **`app/tasks`:** `layeredTasks` merges the task tables; a project task replaces a layer's task of the same name.
  `createApp` turns tasks on when any layer has the folder.
- **Builds:** the layers' catalogs, tasks and content were already bundled at `.whippet/layers/<n>/` (0437). The
  build's `marked` prerender mode now reads a layer's `.md` pages through `builtSource`, `--static` checks the
  layers' pages for a prerendered URL, and the static checks see a layer's server routes and middleware.

A layer's own `i18n.messages` or `content.dir` option is not read: the folder name is the project's. The project wins
everywhere, as for pages.

## Tests

`packages/whippet/test/modules/layer-folders.test.ts`. The `--static` coverage change is covered by reading; a
layered static build was not run.
