# 0317: The navigation example and its browser tests

**Status:** accepted, 2026-12-30. Part of [0011](0011-navigation-spa-effect.md).

`examples/navigation` is a small file-routed site with `navigation: true` and a strict Content Security Policy
(`default-src 'self'; script-src 'self'; style-src 'self'`, no `unsafe-*`). Its layout has a persisted live
counter (`data-persist="player"`), and the About page links a stylesheet of its own, which the test server delays
by 400 ms. The test server also answers a redirect (`/old-about`) and JSON (`/data`) in front of the app, and can
swap the app for a new build, as `examples/todo` does.

`test/navigation.e2e.ts` (Chromium, in `bun run e2e`) checks, with a mark on `window` that survives a swap and
not a full load: no reload, title and meta updated, the new stylesheet applied when the page first shows and
removed when it leaves, redirects, `data-reload`, JSON and POST forms load fully, same-page hash links only
scroll, a new build loads fully, GET forms, the persisted counter keeps its element and count and keeps working
(also after back from the cache), back and forward with scroll, back after a reload, focus on the heading and the
polite announcement, the progress bar and `aria-busy`, axe on navigated pages, hover prefetch serving the click
without a request, everything without JavaScript, and no CSP violation in any test.

Pure rules (link and form eligibility, the head plan, caches, response classification, settings, the option and
the asset) are unit tested in `packages/whippet/test/client/navigate.test.ts`.

No new dependencies.
