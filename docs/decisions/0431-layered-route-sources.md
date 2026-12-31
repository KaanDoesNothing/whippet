# 0431: `pages`, `api`, `middleware` and `public` take lists

**Status:** accepted, 2026-12-30. Needed by modules (0430) and layers (0433).

The plugin options widen and keep the single-folder form:

- `pages` and `api`: `string | RouteSource[]`, where `RouteSource = string | { path, file }`. Folders merge **by
  path** into one tree (`router/sources.ts`), later entries winning. `{ path: "/admin/stats", file }` places one file
  at a route written with file-route names (`/users/[id]`, `/api/beacon`). The scanners walk the tree, so naming
  rules, layouts, `_middleware.ts`, 404 and error pages work across folders: a base's `_layout.whip` wraps a
  project's page.
- `middleware`: `string | string[]`, folders (their modules in name order) and single files, run in list order.
- `public`: `string | string[]`; a request is served from the last folder that has the path (`layeredFiles`).
- Each folder entry must still be named `pages` or `api`. A bad single-file route fails with
  `whippet: pages: <path>: <problem>. <fix>.`
- Build steps that scan pages (`styles/extract.ts`, `client/bundle.ts`, `prerender/run.ts`) use
  `scanConfiguredPages(config, root)`, the plugin's own reading of the option. Forms take the last `public` folder
  as the project's.
