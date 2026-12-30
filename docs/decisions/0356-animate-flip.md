# 0356: animate:flip

**Status:** accepted, 2026-12-30. Part of [0012](0012-animations.md).

- Only on an element directly inside a keyed `@for` (WHIP3018), as Svelte requires: only the key says which element
  is which item after a morph.
- Before a live update morphs, the position of every `[data-w-flip]` element in the component is read with
  `getBoundingClientRect` (mid-move included), and a move still running is cancelled. After the morph and after
  leaving elements were put back, each item that is still there and moved by half a pixel or more plays
  `translate(dx, dy) → none` with `composite: "add"`, so it adds to the item's own transform and to an enter or
  leave running on it.
- Duration: `duration` when given, otherwise `√distance × 120` ms as in Svelte, **capped at 400 ms**, so a long list
  reordered from top to bottom does not crawl for over a second. Easing defaults to the built-ins' ease-out.
- Reduced motion: no move.
- Only live updates move items; `show` and client state never reorder a `@for`, which runs on the server.
