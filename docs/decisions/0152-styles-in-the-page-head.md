# 0152: How styles reach the page head, in development and after a build

**Status:** accepted, 2026-12-30. Implements "extracted at build time, deduplicated, one stylesheet per page,
linked through `@whippetHead`" from [0005](0005-styles-and-preprocessors.md) and milestone 4, item 5.

## `@whippetHead` writes a marker

The head is rendered before the body, and by layouts that do not know the page. `@whippetHead` therefore compiles
to `$w.head()`, which returns a marker, and the page renderers (`renderEntry` for file routes, `renderPage` for
`render()`) replace the first marker once the whole page has rendered. The marker is
`<!--whippet-head-<uuid>-->`, random per request and held in an `AsyncLocalStorage`, so:

- no text in the page can forge it (escaped text cannot contain `<`, and a raw string cannot guess the uuid);
- outside a page renderer (calling `Component.render()` directly) `$w.head()` returns `""`, as before (0022);
- nested components that render `@whippetHead`, such as a `Head.whip`, work without passing anything down.

A page without `@whippetHead` gets no styles; nothing is inserted elsewhere behind the author's back.

## Order and deduplication

`orderStyles` (shared by the runtime and the build) walks depth first from each root (the layouts, outermost
first, then the page): a node's `uses` before the node, every id once. Imported themes come before the components
that use them, and a page's own rules come last and can override. Tailwind, when on, comes before everything.

## Development, and servers without a build

All of it goes into one `<style>` element (`</style` inside CSS escaped as `<\/style`, which CSS reads as `/`).

## `whippet build`

The bundler's `whippetPlugin({ styles })` records every compiled template's final CSS and resolved style imports
(absolute paths) while bundling. After bundling, `extractStyles` reads `root`, `pages` and `tailwind` from the
config (without the secret check), scans the pages, and for every page and `404.whip` orders the recorded graph the
same way. Each distinct stylesheet is written once as `dist/_whippet/styles/<sha256, 16 hex>.css`, Tailwind as its
own file shared by every page, and `manifest.json` maps each page file to its file names.

The production server (`production` and a manifest present) links them,
`<link rel="stylesheet" href="/_whippet/styles/<hash>.css">`, and serves the files itself under the plugin's `path`
with `Cache-Control: public, max-age=31536000, immutable`. Serving from the plugin rather than `public/` works
whatever the project calls its static folder, and names that are not 16-hex `.css` files are never looked up.

`render()` in a hand-written route has no page file, so it gets inline styles in production too.

## Not chosen

- **Collecting what rendered** (per request): exact, but the stylesheet would vary per request and could not be
  extracted at build time.
- **One stylesheet for the whole app**: scoped rules would not clash, but global rules of one page would apply to
  every other page, unlike development.
- **Hashing at runtime and serving from memory**: a second instance behind a load balancer could be asked for a
  file it never computed.
