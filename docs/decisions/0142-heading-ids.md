# 0142: Heading ids and the table of contents

**Status:** accepted, 2026-12-30.

## Decision

Every heading gets an `id` made the way GitHub makes them: the plain text, lower-cased, with everything but
letters, marks, digits, connector punctuation, spaces and `-` removed, and spaces turned into `-`. Repeats get
`-1`, `-2`, … and a generated id never collides with an earlier one (`usage`, `usage-1`, then a heading
"Usage 1" becomes `usage-1-1`). A heading with no letters or digits gets `section`. Letters from every script
are kept, so non-English pages get readable anchors.

The compiler computes ids itself instead of using `Bun.markdown`'s `headings: { ids: true }`: deduplication must
span directive children, and the heading list must match the ids exactly.

`headings` is a flat list in document order. `tableOfContents(headings, { minDepth = 2, maxDepth = 3 })` in
`whippet-lang/content` nests it; a skipped level (`##` then `####`) nests under the nearest shallower heading.
Levels 2–3 by default because the page title is usually the only `#`.

## Not done

Explicit ids (`## Title {#custom}`) are not supported: `{` stays literal text (0140). Headings get no
self-link anchor; a layout can add one from `headings`.
