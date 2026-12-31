# 0469: Extras: tests, example and what is left out

**Status:** accepted, 2026-12-30. Closes [0460](0460-built-in-extras.md).

## Tests

- `packages/whippet/test/extras/extras.test.ts`: through the Elysia plugin on `test/extras/fixture`: inlined icons
  and their accessibility attributes, the color mode tag and script, local and (faked) Google fonts with the cache
  hit, a failed download, a generated PNG's size and caching, unknown hashes, prerender output, `robots.txt` in and
  out of production.
- `units.test.ts`: font metrics from WOFF2, TrueType and WOFF (a WOFF made from the TrueType file in the test), every
  option error, the CSS API answer parser, resolution errors, `buildFonts` and the production manifest, icon sets
  with aliases (a fake set in a temporary `node_modules`), every icon diagnostic at its line and column, robots
  rules and injection refusals.
- `deterministic.test.ts`: two builds in two processes and folders give the same files and bytes (0467).
- `examples/site/test/color-mode.e2e.ts` (in `bun run e2e`): no wrongly coloured frame under `script-src 'self'`,
  saved choice over the system, the toggle store and the next page, inline icons, the self-hosted font and
  no third-party request.
- `test/client/navigate.test.ts` still finds no morph code in the navigation bundle.

Line coverage of the new modules is 97% or more, except `og/render.ts` (89%): its branches for a missing or broken
`@resvg/resvg-wasm` need the package absent.

## Example

`examples/site` uses all five: `fonts` (Inter, a variable WOFF2 in `app/fonts`), `colorMode` with a
`ThemeToggle.whip` island (Lucide moon icon), `og` with `app/og/Default.whip` on the about page, and
`site.robots: true`. `examples/dropin` maps the font and template paths to the site's folder.

## Not done

- Icons: no project folder of SVG files as a set; `whippet check` does not look names up; no `Icon` in Markdown.
- Fonts: providers other than Google; TrueType local files (convert to WOFF2).
- Open Graph: no text wrapping helper; no embedding of the WebAssembly renderer in `--compile` builds.
- Color mode: no server-side rendering of the mode (0464 explains why).
