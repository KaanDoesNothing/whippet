# 0011: Smooth page navigation (an SPA feel without client-side routing)

**Status:** accepted, 2026-12-30. The user asked for "Livewire-like routing … like an SPA effect". This changes the
brief's scope: its "Not in version 1" list excludes client-side routing. The design below keeps the reason for that
rule (one router, on the server) and adds only a progressive enhancement on top.

## Decision

With `navigation: true` in the config (off by default), the browser runtime turns same-origin link clicks and
GET form submissions into a fetch of the next page, then swaps the page in place instead of a full load:

- **Routing stays on the server.** The server renders the full page exactly as for a normal request; nothing is
  routed or rendered in the browser. Without JavaScript, or when anything goes wrong, links work as plain links.
- **Swap:** the new `<body>` replaces the current one, keeping `data-persist` elements (decision 0311: morphing would
  need the full runtime on every page, and replacing gives each page's components a clean start); `<title>`, meta tags, stylesheets and the runtime
  scripts in `<head>` are diffed (new stylesheets load before the swap so nothing flashes unstyled).
- **Persisted elements:** an element with `data-persist="name"` (an audio player, a sidebar) is kept, with its
  state, when the next page has an element with the same name. Shared stores (decision 0009) survive navigation.
- **Live components and islands** on the new page start as on a full load; those that are persisted keep running.
- **History:** `pushState` on navigation, back and forward restore the page (from a small cache, re-fetched when
  stale) and the scroll position; hash links scroll as usual.
- **Accessibility:** after a swap, focus moves to the main heading (or `main`), and the new title is announced
  through a polite live region, so screen readers notice the page change.
- **Prefetch:** on hover or focus (after a short delay) or on viewport for links marked `data-prefetch="viewport"`;
  never for links with side effects (only GET, same origin, not `download`, not `target`, not opted out).
- **Opting out:** `data-reload` on a link or form, or on an ancestor, forces a full load; links to other origins,
  files, and pages served without Whippet always load fully.
- **Progress:** a thin progress bar after 150 ms, styled through the CSSOM so strict CSP works.
- **Safety:** a different build id (409 rule from 0181) or a non-HTML response falls back to a full load; redirects
  are followed and the final URL is shown; no `eval`, so it works under the strict CSP of milestone 9.

It is a plain attribute vocabulary (`data-persist`, `data-reload`, `data-prefetch`) plus one config flag, not new
template syntax.
