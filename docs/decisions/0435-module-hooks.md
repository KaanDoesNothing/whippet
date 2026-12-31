# 0435: Module hooks

**Status:** accepted, 2026-12-30.

`whippet.hook(name, fn)` registers a hook; hooks run in module order and are awaited.

| Hook                         | Value                | Called by                                                     |
| ---------------------------- | -------------------- | ------------------------------------------------------------- |
| `modules:done`               | the final config     | `resolveProject`, after every setup                           |
| `app:created`                | the app              | `createApp`, after the module plugins, before `app/server.ts` |
| `build:before`, `build:done` | `{ root, outdir }`   | `runBuild`, before bundling and once the output is in place   |
| `prerender:routes`           | `{ paths }`, mutable | `prerenderBuilt`, before prerendering                         |

**Not chosen: `render:html`.** A hook that rewrites every page's HTML would run after streaming and conflict with
compression (0252) and the page cache. Head tags (0434) and plugins cover the uses we know of.
