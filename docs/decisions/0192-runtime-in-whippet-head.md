# 0192: Linking the runtime from `@whippetHead`, only on pages with a live component

**Status:** accepted, 2026-12-30. Extends [0152](0152-styles-in-the-page-head.md).

## Decision

The per-request store behind `@whippetHead` (0152) holds the marker and a `live` flag. The live server calls
`useLiveRuntime()` from `server/head.ts` when it renders a component root (`renderLive`), which sets the flag.
After the page has rendered, `renderWithHead` fills the marker with the head tags, the styles and, when the flag is
set, `PageStyles.live()`: `<script type="module" src="<path>/runtime/<hash>.js"></script>`. The Elysia plugin
passes `live` through `createPageStyles`; without the plugin there is no runtime, as there is no snapshot key.

Pages without a live component load no JavaScript at all, as the brief asks.

## Why a flag rather than looking at the HTML

Searching the rendered page for `data-whippet=` would also find it in text. The flag is set by the code that
writes the root, in the same `AsyncLocalStorage` as the marker, so nested components and layouts need nothing.

## Gaps

- A page with a live component but no `@whippetHead` gets no runtime and its component does nothing in the
  browser. 0152 chose not to insert anything behind the author's back; a development warning (or a lint rule) for
  this case should follow.
- A module script is deferred, so a click before the script has run does nothing (or submits a form normally if
  the page is large and slow). Server-rendered forms without `.prevent` still work without the runtime.

The missing-head case is reported since [0485](0485-missing-head-warning.md).
