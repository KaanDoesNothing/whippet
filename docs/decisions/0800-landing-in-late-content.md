# 0800: A `#hash` target and the saved scroll position wait for late content

**Status:** accepted, 2026-12-31. Item 2 of [0022](0022-loop-wave-four.md). Closes the first two gaps of
[0777](0777-streamed-navigation-tests-and-gaps.md). Refines [0316](0316-navigation-accessibility.md)'s focus rule
and [0775](0775-streamed-navigation.md)'s scroll on back and forward.

## The problem

A streamed page shows its shell first. Two things navigation does when a page shows need content that may not be
there yet:

- **A `#hash` target inside an `@await` block.** At the swap it is missing, so focus went to the main heading and
  the target was never reached.
- **The saved scroll position on back or forward** to a streamed page fetched again. The shell, with its
  `@pending` content, is often shorter, so the position was clamped and stayed short.

## The rule

The page lands where it should **as the content arrives**, until the visitor takes over.

- **Navigation.** `show` passes the URL's hash and the saved position to the `late` chunk with navigation's own
  `moveFocus`. After each chunk is placed (and once more at the end of the stream):
  - a hash whose target was not in the shell: once the target is in the page, it is scrolled into view and
    focused, exactly as `show` does for a target that was there at once; this happens once;
  - a saved position: `scrollTo(x, y)` again, so it is reached as soon as the page is tall enough. It is applied
    after every chunk, not only until first reached, because content placed above the window afterwards moves
    what the position shows; at the end of the stream it is where it was when the visitor left.
- **Full load.** The browser already scrolls to a target that arrives while the document is parsing (Chromium
  does it when parsing ends; the HTML standard lets it retry until then), and sets `:target`. Whippet leaves that
  alone and does not move focus, as a full load does not for a target that was there at once.
- **The visitor takes over** with `wheel`, `keydown`, `touchstart` or `pointerdown` (capture, passive), or when
  focus is no longer where navigation put it. From then on late content moves neither scroll nor focus. Input
  events, not `scroll` events: navigation's own `scrollTo` and the browser's scroll anchoring fire `scroll` too.
- On a full load the browser does not respect that: Chromium jumps to the target when parsing ends even after the
  visitor scrolled. So the stream script listens for the same events and, when the target arrives after them,
  places it **without its `id` until the `load` event**. The browser finds nothing to jump to; the id is back for
  scripts and later links. `:target` does not match it then (a limit in the guide).

## Rejected

- **Waiting for the whole stream before scrolling**: the shell would show at the top, then jump seconds later
  even when the target was early in the stream.
- **Treating any `scroll` event as the visitor's**: navigation's own scroll and scroll anchoring would cancel the
  landing at once.
- **Moving focus on a full load too**: a full load never moves focus to a target, so neither does a late one.
- **Fighting the browser's jump on a full load with a `scrollTo` back**: the jump would show for a frame, and
  Chromium keeps the fragment anchor in view on later layouts until load.
- **Changing the URL (`replaceState` without the hash) to stop the jump**: the address bar would lose what the
  visitor followed.
