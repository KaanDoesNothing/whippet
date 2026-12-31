# 0461: Self-hosted fonts

**Status:** accepted, 2026-12-30. Part of [0460](0460-built-in-extras.md).

## Decision

`fonts: { families: [{ name, weights, styles, source, subsets, fallback, preload }] }`.

- `source: "google"`: the Google Fonts CSS API (`css2`) is asked with a current Chrome user agent, so it answers with
  WOFF2. Only faces of the configured subsets (default `latin`, `latin-ext`) are kept, and only files on
  `https://fonts.gstatic.com/` are downloaded. The answer (as a list of faces) and every file are cached in
  `.whippet/fonts/`, named by a hash of their URL, written through a temporary name.
- `source: "local"`: `app/fonts/<slug>-<weight>[-italic].woff2` (or `.woff`). A path is one file for all weights
  (`font-weight: 400 700`), as a variable font.
- Files are served by the existing asset server (0371) under `<path>/assets/<stem>.<hash>.woff2`: in development
  they are recorded in the process's asset graph; `whippet build` copies them into the build's asset folder and
  writes `_whippet/fonts.json`, which the production server reads instead of resolving. A static build copies the
  asset folder already.
- The stylesheet (`@font-face` with `font-display: swap`, the fallbacks of 0462, and `:root { --font-<slug>: ... }`)
  is served at `<path>/fonts/<hash>.css`, immutable. It is linked, not inlined, so `style-src 'self'` allows it.
- `@whippetHead` preloads each family's main file (Latin, upright, weight nearest 400) with `crossorigin`, as font
  preloads require.

## Privacy

Loading fonts from Google's servers sends every visitor's IP address and the page's referrer to Google. A German
court found that unlawful without consent (LG München I, 3 O 17493/20, January 2022). Downloading at build time
means the visitor's browser only ever talks to the site. The server itself contacts Google only while building, or
once in development, and never at runtime in production.

## Not chosen

- **Other providers** (Bunny, Fontshare, Adobe): each has its own API. Google and local files cover most sites; a
  provider is a small module when someone needs one.
- **Downloading at runtime in production:** a first request would wait on a third party, and a build that works
  offline is easier to trust.
- **Subsetting to the characters a site uses:** needs a font toolchain; `unicode-range` already makes browsers fetch
  only the subsets a page needs.

No dependency was added.
