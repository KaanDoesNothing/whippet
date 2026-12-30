# 0314: Prefetch, the caches and history

**Status:** accepted, 2026-12-30. Part of [0011](0011-navigation-spa-effect.md).

## Prefetch

- On hover or keyboard focus after 65 ms (Livewire uses 60 ms, Turbo 100 ms), and at once on a primary-button
  pointer press (a press comes 100 ms or more before its click, so touch gets a head start too).
- On viewport, through one `IntersectionObserver`, for links marked `data-prefetch="viewport"`, or every eligible
  link with `prefetch: "viewport"`; each link once, re-scanned after every swap.
- Only links a click would navigate in place (same origin, a page rather than a file, no `target`, no `download`,
  no `data-reload`, not a hash link on the same page), so a prefetch never does what a click would not. Never when
  the browser asks to save data (`navigator.connection.saveData`), never with `cache: 0`.
- A prefetched answer serves one click within 30 s, then is dropped.

## Back and forward

When a navigation leaves a page, a copy of its document is kept by history entry (`cache` entries, five minutes),
with typed field values written into the copy. Back and forward show that copy without a request (live components
keep the snapshot they last had, which matches what they showed). An entry that left the cache, or that
navigation never saw, is fetched. The copies live in memory only, so a reload starts fresh.

`history.scrollRestoration` is `manual`. Positions are kept in memory on every scroll and written to
`history.state` (under the key `whippet`, next to the app's own fields) once scrolling pauses for 150 ms, because
browsers limit how often `replaceState` may run. With manual restoration the browser no longer restores scroll on
a reload, so navigation does it from `history.state` when the page was reloaded or reached by back or forward.

A hash link on the same page is left to the browser (no fetch). A link to another page with a hash scrolls to its
target after the swap. Following a link to the page on screen replaces the history entry instead of adding one.
