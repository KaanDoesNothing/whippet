# 0630: `whippet build` writes the files the extras read at runtime

**Status:** accepted, 2026-12-31. Fixes [0461](0461-self-hosted-fonts.md) and [0467](0467-open-graph-image-urls-and-caching.md)
in builds; applies to both asset pipelines of [0476](0476-vite-as-asset-pipeline.md).

## The problem

A built copy of `examples/site` answered `/about` with an error: the Open Graph renderer opened
`dist/app/og/inter-bold.ttf`, which the build never wrote. The self-hosted font was missing too: `buildFonts` got the
config from `projectConfigAt(root)`, which only has a config for projects with layers or modules (0435), so for any
other project it saw no `fonts` key, wrote no `_whippet/fonts.json`, and the built server looked for the source
`app/fonts/inter.woff2` under `dist/` and fell back to system fonts.

## Decision

- `runBuild` reads the config file's default export when `projectConfigAt` has none, and passes that value to every
  build step that reads a config key (`fonts`, `og`, `toasts`).
- `buildOgFiles` (`src/og/build.ts`) copies each `og.fonts` file to the same project-relative path under the output,
  where the built server resolves it, as in development. A font that does not exist, or lies outside the project
  (the built server would look outside its own folder), stops the build with `og.fonts: ...`.
- The template needs nothing new: it is a `.whip` file under `app/`, which the build bundles with the pages.

Both pipelines share these steps, since Vite only makes the browser scripts. `test/vite/site-parity.test.ts` checks
that both builds have the font files, link the font stylesheet and serve the Open Graph PNG of `/about`;
`test/extras/units.test.ts` covers `buildOgFiles`.

## Gaps

An `og.template` outside `app/` and the pages folder is not bundled, so the built server cannot import it. Icons
need nothing: the loader inlines their SVG data into compiled templates (0463).
