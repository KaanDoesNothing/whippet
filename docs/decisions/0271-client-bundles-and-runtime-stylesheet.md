# 0271: One client bundle per page, and the runtime's stylesheet

**Status:** accepted, 2026-12-30. Implements the bundling half of [0260](0260-client-state-contract.md).

## Recording the modules

The Bun plugin records every compiled component's `result.client` by component id (`ClientSource`: id, `.whip`
file, code). At runtime the record is process-wide, on `globalThis` under `Symbol.for("whippet.clientSources")`, so
the loader registered from `bunfig.toml` and the Elysia plugin share it even if two copies of the module load.
`whippet build` passes its own map (`whippetPlugin({ clients })`), like the style graph (0152).

## Which modules a page gets

The components **reachable** from the page's layouts and the page through their imports, the graph the styles
already follow (`styles.uses()`, 0152), intersected with the ids that have a client module. Not only what rendered:
a live component may show a client child after an action, and its module must already be there.

`@whippetHead` asks for the bundle when the page rendered a `data-w-client` attribute (escaped text cannot contain
`data-w-client="`, so only real markup or raw HTML can ask; the worst raw HTML can do is load the page's own
modules) or a live component. The runtime is linked when a live component rendered or a bundle was linked, after
the styles: `<link rel="stylesheet">` for the runtime CSS, the runtime script, then the bundle.

## The bundle

`Bun.build` of a virtual entry that imports each module (resolving its own imports, such as stores, from the
`.whip` file's folder) and calls `register({ id: module })`. `register` is imported from
`../runtime/<hash>.js`, external and relative, so the bundle and the runtime's `<script>` resolve to the same URL
and share one module instance, and the bundle does not depend on the plugin's `path`. Minified, content-hashed,
served at `<path>/client/<hash>.js` with the runtime's cache headers.

- **From source** it is built on first use per set of modules and code (so a template changed under `bun --hot`
  gets a new bundle) and kept in memory.
- **`whippet build`** writes, under `_whippet/client/`, one bundle per distinct set of modules the pages reach (a
  page's layouts, itself, its 404 and error pages), one bundle of every module for pages rendered by hand-written
  routes, and `manifest.json` (`modules`, `bundles` by sorted ids, `all`). A production server picks the page's set
  or `all`. The runtime file is now written when any template is live **or** has client code.

## The runtime's stylesheet

```css
[data-whippet],
[data-w-wrap] {
  display: contents;
}
[data-w-show][hidden] {
  display: none !important;
}
```

Served at `<path>/runtime/<hash>.css`. It replaces the live root's inline `style="display:contents"` (0180), so a
`style-src` without `'unsafe-inline'` works, and it gives the compiler's wrapper roots no box and lets `show` win over
the page's own `display`. A page with a live component but no `@whippetHead` gets no runtime anyway (0192); its
root is now an ordinary `div`.

## Not chosen

- **One bundle for the whole app:** simpler, but every page would download every component's code.
- **Bundling only what rendered:** exact, but misses components a live update shows later, and a production server
  has no sources to bundle from.
- **A global (`window.__whippet`) or an event to hand modules to the runtime:** the import by URL needs neither,
  and works whatever order the scripts load in.
- **Applying `display: contents` from the runtime script:** the layout would shift when the script runs.
