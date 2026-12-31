# 0440: The DevTools panel of `whippet dev`

**Status:** accepted, 2026-12-30. Item 4 of [0013](0013-nuxt-parity-scope.md). Builds on the dev server of
[0120](0120-dev-server-process-model.md) to 0122. Ideas taken from Nuxt DevTools (one panel
per app, a floating button, a keyboard shortcut, open in editor); the implementation is Whippet's own.

## What it shows

Seven tabs: **Page** (URL, route pattern, page file, layouts, params, query, each `@route` section's data and time,
render and total time), **Components** (the server render tree, outermost layout first, times, live components
marked, every file opens in the editor), **Live** (each live component's decoded snapshot: state, props, identity,
issued, expiry, build; then the action log with component, action, status and time), **Client** (client roots with
the state they were rendered with, persisted stores), **Routes** (pages, server routes, global middleware),
**Requests** (latest pages, actions and `/api` calls with `Server-Timing`) and **Problems** (the last failed build).

## How it reaches the page

- The reload script `whippet dev` already adds to every HTML page (0120) imports
  `/__whippet/devtools/panel.js`. No second tag, no change to the HTML the app writes, and the overlay page gets the
  panel too.
- The script is `src/devtools/panel/main.ts`, bundled once per dev server with `Bun.build`. Its stylesheet is a
  separate file linked inside an open shadow root. Both come from the page's own origin, so a strict
  `script-src 'self'` / `style-src 'self'` policy allows them; nothing is inline and nothing is evaluated.
- Everything is built with `createElement` and `textContent`, never from HTML strings, so app data cannot inject
  markup into the panel.
- The host element is appended to `<html>`, outside `<body>`, so smooth navigation (0311), which replaces the body,
  keeps it.

## Accessibility

A floating button (`aria-expanded`, `aria-controls`, `aria-keyshortcuts="Shift+Alt+D"`) toggles a labelled
`aside`. `Shift+Alt+D` (matched on `KeyD`, so macOS's Option characters do not matter) toggles from anywhere; focus
moves to the selected tab when it opens and back to the button when `Escape` closes it. Tabs follow the ARIA tabs
pattern (roving `tabindex`, arrow keys, `Home`, `End`). No scrolling inside `pre`: long values wrap, so the only
scroller is the focusable tab panel. Colors are the docs site's (zinc, cobalt, teal; 0085) with AA contrast in both
color schemes. The e2e test opens it from the keyboard and runs axe at full width and at 360 px.

## Staying current

While open, the panel asks for its state once a second and redraws only when the answer changed, keeping focus on
the same button inside it. A `MutationObserver` on `data-whippet` asks at once after an action that updates the
attribute.

## Rejected

- Injecting a second `<script>` from the proxy: more rewriting of app HTML, and the trace id needs no tag (0441).
- An iframe: a separate document would need its own CSP allowance (`frame-src`) on the app's pages.
- Reading the runtime's live signals for client state: it would add bytes to the browser runtime, whose size is a
  benchmark (0365). See 0449.
