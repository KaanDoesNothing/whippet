# 0517: Helper scripts, styles, words and size

**Status:** accepted, 2026-12-30. Serves [0513](0513-toasts.md) to [0516](0516-keyboard-shortcuts.md).

## Where the code lives

Nothing of the helpers' UI is in the runtime. Its share is `mod` and the typing rule (`modifiers.ts`, `handlers.ts`)
and the `clock` binding (`clock-store.ts`), about 0.2 kB gzipped.

- **Page bundles.** `toast`, `confirm`, `copy`, `share` and `shortcut` are imported by the client module of a template
  that uses them (0511), so their code reaches only those pages, in the page's client bundle. All five together are
  about 5.6 kB gzipped.
- **UI scripts.** Two separate scripts, bundled from source on first use and served at `<path>/ui/<hash>.js`
  (`client/ui/asset.ts`): `toasts` (2,344 B gzipped), linked on every page with `toasts: true`, and `shortcuts`
  (3,898 B), linked when the page's HTML has ` data-shortcut="`. `@whippetHead` gets them through the `helpers` slot of
  the page styles (`server/head.ts`), after the push script. The prefix is not `<path>/helpers/`, which the app helpers
  script (0530) uses. `bench/run.ts` reports both sizes; `bench/baseline.json` holds them.

## Shared state, styles and motion

- Page-wide state (the toast region, the shortcut registry, adopted stylesheets) sits on `globalThis` under
  `Symbol.for` keys, because a UI script and a page bundle may both carry the module.
- Styles are constructed stylesheets added to `document.adoptedStyleSheets`, which a strict `style-src 'self'`
  allows. Selectors use `data-w-` attributes, so apps restyle them with ordinary CSS. Dark colours follow
  `prefers-color-scheme` and the `dark`/`light` class of color mode (0464).
- Entrances and exits use the Web Animations API (a short fade and rise, none under `prefers-reduced-motion`). The
  animations module (0352) lives in page bundles behind the runtime's hook and is not reachable from a UI script.

## Words

The default labels (region name, Dismiss, OK, Cancel, Keyboard shortcuts, Close, Copied, Could not copy, Link copied)
follow the document's `lang` for English, German, French, Spanish, Italian, Dutch and Portuguese, English otherwise.
Every one that a call shows can be passed as an option. The app's own catalogs (0292) are not sent to the browser.

## Production

The UI scripts are bundled with `Bun.build` from the package's source on first request, in development and production
alike, rather than written by `whippet build`; a Vite build (0476) uses the same Bun bundle.
