# 0462: Size-adjusted font fallbacks, read from the font itself

**Status:** accepted, 2026-12-30. Part of [0461](0461-self-hosted-fonts.md).

## Decision

Each family gets `@font-face { font-family: "<name> Fallback"; src: local("Arial"); size-adjust; ascent-override;
descent-override; line-gap-override }` (Times New Roman for `fallback: "serif"`, Courier New for `"monospace"`), and
`--font-<slug>` lists the font, then the fallback, then the generic family. While the web font loads, text in the
fallback takes the same room, so the page does not shift when it swaps (`font-display: swap`).

The numbers come from the family's main file, read by `src/fonts/metrics.ts` without a dependency:

- WOFF2: the table directory (`UIntBase128` lengths, known-tag indices, transform flags) and one Brotli stream
  (`node:zlib` `brotliDecompressSync`); WOFF: zlib per table (`inflateSync`); TrueType and OpenType directly.
- `head.unitsPerEm`, `hhea` ascender, descender and line gap.
- The average width of English text: the lowercase letters and the space weighted by frequency, as `OS/2` version 2
  defined `xAvgCharWidth`, from `cmap` (format 4) and `hmtx` (a transformed WOFF2 `hmtx` keeps its advance widths
  first, after a flags byte). Newer fonts store an average over all glyphs in `xAvgCharWidth`, which gave Inter a
  `size-adjust` of 138%; the weighted average gives 107.5%, matching what Next.js computes (107.4%). `xAvgCharWidth`
  is the fallback when a letter has no glyph.
- The local fonts' metrics are constants: their published `xAvgCharWidth` is the version 2 weighted average.

`size-adjust` is the ratio of the two averages; the overrides are the font's metrics divided by it.

## Not chosen

- **`fontkit` or `opentype.js`:** a dependency for five numbers.
- **`xAvgCharWidth` alone:** wrong for modern fonts, as measured above.

A font whose tables cannot be read still loads; only its fallback is left out.
