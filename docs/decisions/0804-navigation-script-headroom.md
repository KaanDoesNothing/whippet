# 0804: Headroom in the navigation script budget

**Status:** accepted, 2026-12-31. Item 2 of [0022](0022-loop-wave-four.md). Closes the budget gap of
[0777](0777-streamed-navigation-tests-and-gaps.md). Applies [0647](0647-navigation-script-chunks.md) once more. The
`navigation script (gzip)` baseline stays **5,279** bytes; it was not raised.

## Why

After [0775](0775-streamed-navigation.md) the script was 5,793 bytes gzipped, +9.7% on its baseline, about
14 bytes under the 10% budget. Records 0800 and 0802 add 61 bytes to it (the landing arguments, the prefetch
timer), so room had to be found first, without changing what navigation does.

## What changed

Measured with `bun bench/run.ts --check` (Bun 1.5.0, gzip), each step on top of the one before:

| Step                                                                    | Script | Change |
| ----------------------------------------------------------------------- | -----: | -----: |
| Before (main)                                                           |  5,793 |        |
| Records 0800 and 0802                                                   |  5,849 |    +56 |
| The live region's styles as one `cssText` string                        |  5,837 |    -12 |
| `PageCache` class to `pageCache` function, without the unused `clear()` |  5,765 |    -72 |
| Copying typed values into the back/forward copy moved to chunk `fields` |  5,675 |    -90 |
| Record 0802: a prefetch a click took is never let go                    |  5,680 |     +5 |

- **`cssText`.** One CSSOM assignment instead of an object of ten properties. A `style-src` without
  `'unsafe-inline'` allows the CSSOM, as before; the e2e suite fails on any violation.
- **`pageCache`.** The same rules (size, age, oldest out first), as plain functions over a `Map`, which minify to
  less than a class with private fields and a constructor. `clear()` had no caller.
- **Chunk `fields`.** The copy of a page kept for back and forward is still taken by the script when the visitor
  leaves; writing the values typed into its fields into it is `copyFields` in `navigate/fields.ts`, loaded only when
  the page left has an `input`, `textarea` or `select`. The swap waits for it next to the new stylesheets, so the
  copy is complete before the page changes, as before. `@whippetHead` preloads the chunk on pages whose HTML has a
  field (`<input`, `<textarea`, `<select`, which escaped text cannot hold), so it is there before the first click.
  Offline, the copy keeps the fields as the server sent them, as a full load would.

## Sizes

| File                     |             Before |                  After |
| ------------------------ | -----------------: | ---------------------: |
| Navigation script (gzip) |              5,793 | 5,680 (+7.6% of 5,279) |
| Chunk `late` (gzip)      |              1,421 |                  1,799 |
| Chunk `fields` (gzip)    |                  — |                    324 |
| Other chunks             | 658, 391, 483, 423 |              unchanged |

Without records 0800 and 0802 the script would be 5,619 bytes (+6.4%). About 125 bytes of the budget are left.
`late` grew by the landing of 0800, which only streamed navigations load. The baseline file now tracks the
`late` and `fields` chunks too (1,799 and 324), so they cannot grow unnoticed; no existing entry changed.

## Tried and dropped

- **The viewport prefetch observer as a chunk** (it is opt-in): 13 bytes saved. Each chunk costs about 30 bytes
  in the loader (its hashed file name compresses badly), which ate the rest.
- **Moving `data-persist` elements as a chunk**: 23 bytes saved, for an extra load on every page of sites that
  persist a player or a sidebar.
- **Moving the whole back/forward copy, or the screen reader announcer, to a chunk**: about 150 bytes each, but
  they run on every navigation; a chunk would only add a request, not save one.
- **Making GET form submission lazy**: whether to call `preventDefault()` must be known in the `submit` event.
