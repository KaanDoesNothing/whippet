# 0925: A theme toggle without the browser runtime: `data-color-toggle`

**Status:** accepted, 2027-01-01. Finding 8 of [0910](0910-content-dogfooding-findings.md); the user left the call
to Claude. Extends [0464](0464-color-mode-without-a-flash.md) and [0465](0465-color-mode-in-browser-code.md).

## Problem

A theme toggle was a `@client` component with the `colorMode` store, so every page of the magazine downloaded the
browser runtime (30 kB, 11 kB gzipped) and a client module for one button: about two thirds of each page's weight.
The color mode script that runs before paint already knows how to read, apply and save the mode.

## Decision

- **The color mode script handles `data-color-toggle`.** One click listener on `document`, set while the head
  script runs (before the body exists, so it needs no waiting): a click inside an element with `data-color-toggle`
  switches between light and dark, or chooses the mode the attribute names (`"light"`, `"dark"`, `"system"`, for a
  three-button switcher). It saves the choice under the same key, applies it the same way, and dispatches the same
  `whippet:color-mode` event `setColorMode` sends (without its `detail`, which the store never read: it reads
  `<html>`), so a `colorMode` store on the page follows. A template writes a bare `data-color-toggle` as `="true"`,
  so only the three mode names count as named.
- **`aria-pressed` is kept right**: pressed in dark mode for a bare toggle, pressed while its mode is the preference
  for a named one; set once the document is parsed (`DOMContentLoaded`), on every `whippet:color-mode` event (its
  own click, or the runtime's `setColorMode`), and on `whippet:navigated`, after smooth navigation swapped a page in.
  The browser runtime and the navigation script get no new code: a first version synced the buttons in the
  runtime's color mode module, which pushed the navigation chunk 13% over its size baseline.
- **An attribute, not a component or a helper script.** It is a plain author-facing data attribute, like
  `data-persist` (conventions), needs no template syntax, and adds nothing to pages without `colorMode`. A
  separate helper script (as toasts and shortcuts have, 0594) would be a second request on every page; the head
  script is already there and cached.
- **Size.** The script grew from 616 to 1,000 bytes (336 to 606 gzipped), still one small cached request and under
  1 kB, which a unit test now holds it to. It dropped its fallbacks for missing settings (the tag always carries
  them) to stay there.
- **CSP.** Still a same-origin file with no inline code and no `eval`; `script-src 'self'` allows it.

## Numbers (the magazine, before and after)

In the static build, gzipped HTML + CSS + JS per page: 14.2 to 17.8 kB before (home 15.5 kB), 2.9 to 4.4 kB after
for every page but `/search` (home 4.1 kB); `/search` keeps its island and the runtime (17.7 kB). Uncompressed as
Chromium downloads them from `whippet start`: 40.0 to 49.4 kB before (home 45.1 kB), 7.3 to 13.3 kB after (home
12.4 kB), `/search` 47.0 kB. The magazine's static test now also holds pages without the island to 8 kB gzipped.

## Limits

- Without JavaScript the button does nothing (as the `@client` toggle did); the page follows the system when its
  CSS has a `prefers-color-scheme` query.
- While the preference is `"system"`, a bare toggle's `aria-pressed` does not follow a change of the system's mode
  until the next click or page; the store does.

Tests: "color mode script" in `packages/whippet/test/extras/units.test.ts` (the script run against a stand-in
document); the magazine's dark mode e2e test, in Chromium, Firefox and WebKit, which also checks that no runtime is
loaded; the magazine's static page weight test.
