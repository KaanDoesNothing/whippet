# 0923: Open Graph images warn about characters no font has

**Status:** accepted, 2027-01-01. Finding 6 of [0910](0910-content-dogfooding-findings.md); the user left the call
to Claude. Extends [0466](0466-open-graph-images-and-resvg.md).

## Problem

resvg draws a box for a character that none of `og.fonts` has, and says nothing. The magazine's first French preview
images had a box for every "à"; `examples/site`'s German About preview has one for "Ü". Nothing warned in
`whippet dev` or in the build.

## Decision

- **Check the text against the fonts' character maps.** `og/glyphs.ts` reads each font's Unicode `cmap`
  subtables (formats 4 and 12, which every TrueType and OpenType font in use has), takes the text of the SVG's
  `text` elements (entities decoded), and lists the characters no font covers. Spaces and invisible format
  characters are skipped. A font whose map cannot be read covers nothing, so its characters are reported rather than
  assumed. No new dependency: the table is small and its format is fixed.
- **A warning through the app's logger,** once per image (per hash, the same key that caches it), when a page hands
  out its image: in `whippet dev` on the first request, and in the build's prerender pass, which renders every page
  and prints the app's log. It names the page, each character with its code point, and the fix.
- **Fallback fonts are the fonts list.** resvg already draws a character the first font lacks with the next font that
  has it (checked with the two example fonts), so `og.fonts: ["inter.ttf", "dejavu.ttf"]` is the option; the check
  counts a character as covered when any listed font has it. A separate `fallbackFonts` key would say the same
  thing twice. The Open Graph guide and the option's TSDoc now say so.
- **`examples/site`** keeps its ASCII Inter subset (Whippet's tests read it) and adds the magazine's Latin-1 DejaVu
  subset after it, so its German preview draws "Ü"; the magazine's static build test asserts no glyph warning.

## Limits

- Only `text` elements are read; text drawn from paths or images is not text.
- The check does not know a font's shaping: a character present as a glyph but needing a combining sequence the font
  cannot compose is not caught.
- A build does not fail on the warning: a box in a preview image is a flaw, not a broken page.

Tests: `packages/whippet/test/extras/glyphs.test.ts`, "text a font cannot draw is a warning ..." in
`test/extras/extras.test.ts`, and the magazine's `test/static.test.ts`.
