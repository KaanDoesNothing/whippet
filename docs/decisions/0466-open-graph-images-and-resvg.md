# 0466: Open Graph images: a `.whip` template to SVG, resvg to PNG

**Status:** accepted, 2026-12-30. Part of [0460](0460-built-in-extras.md). Adds an optional peer dependency.

## Decision

`og: { template: "app/og/Default.whip", fonts: ["app/og/inter-bold.ttf"] }`. The template is an ordinary component
that renders one `<svg width="1200" height="630">`; it receives `title`, `description`, `path` and the keys of the
page's `og` load (0467). SVG is written in Whippet like HTML, so no new syntax and no layout engine are needed.

## Rasterizing: `Bun.Image` cannot

`Bun.Image` (0370) decodes JPEG, PNG, WebP, GIF, and HEIC/AVIF with OS codecs; its `Format` type has no SVG, and an
SVG input rejects. `Bun.WebView` can screenshot, but needs Chrome outside macOS, which a server should not need.

Options:

1. **Satori + resvg** (Nuxt OG Image, Vercel): HTML/CSS layout to SVG, then resvg. Satori brings Yoga (WebAssembly)
   and its own CSS subset; the template here already is SVG.
2. **`@resvg/resvg-js`:** native per platform, the problem 0370 avoided.
3. **Chromium via Playwright:** hundreds of megabytes.
4. **`@resvg/resvg-wasm`:** chosen. One package, about 2.5 MB of WebAssembly, no install scripts, MPL-2.0, the same
   renderer as option 1's last step.

It is an optional peer dependency of `whippet-lang` (`^2.6.0`), loaded with `loadPackage` (0153) only when an image
is rendered, and a dev dependency of the workspace (pinned `2.6.2`) for the example and tests. The WebAssembly module
is initialised once per process; a missing package is reported on each attempt with the install command.

## Fonts

The WebAssembly build cannot read system fonts, so `og.fonts` (TrueType or OpenType, required) are passed as
buffers; the first is the default family. WOFF2 is not accepted by resvg. The example ships a 21 KB Latin subset of
Inter Bold (SIL Open Font License; the copyright notice is in the font's `name` table).

## Not chosen

- **Reusing the `fonts` option's files:** they are WOFF2. Downloading TrueType variants for images is possible
  later.
- **Automatic text wrapping:** SVG has none; a helper can come when a real template needs one.
