# 0312: Navigation events and the runtime hook

**Status:** accepted, 2026-12-30. Part of [0011](0011-navigation-spa-effect.md).

Two events on `document` are the only contract between the navigation script and the live runtime:

- `whippet:navigate` (cancelable, `detail.url`): before a link or form navigation starts. `preventDefault()` keeps
  the page (an "unsaved changes" prompt). Back and forward do not fire it: the URL has already changed.
- `whippet:navigated` (`detail.url`, the URL after redirects): after the new body, head, scroll and focus are in
  place. Apps use it for analytics.

The runtime (`src/client/index.ts`) listens for `whippet:navigated`, connects every `data-whippet` root it has not
connected yet, then calls `connectAll(document.documentElement)` for client components, which also releases client
roots that left the page. Persisted components are the same elements, so they stay connected and keep running.
Shared stores (0009) live in the runtime's module, which is never re-run, so they survive.

A page's client bundle (0271) that ran on an earlier page is not run again (the browser keeps one instance of a
module per URL); its modules stay registered in the runtime, so `connectAll` finds them. A new bundle runs when the
head merge adds it, and registers its modules then.

## Open, for the runtime

Live components that leave the page are not released by the runtime today: their `effect` and any `.window`
listeners stay until the next full load, so a long session of navigations leaks, and a `.window` handler of a
component that left still runs. The runtime should release live roots that are no longer connected after
`whippet:navigated`, as `connectAll` does for client roots. Raised with the lead.
