# 0512: `whippet-lang/format` and the `clock` store

**Status:** accepted, 2026-12-30. Implements item 3 of [0015](0015-quality-of-life-helpers.md).

## Functions

`relativeTime`, `date`, `number`, `currency`, `list` and `bytes`, each a thin function over `Intl` with one cached
formatter per locale and option set. No dependency and no server import, so the module is safe in the browser (0511).

- **Locale.** On the server, the request's locale: `whippet-lang/i18n` registers a reader under
  `Symbol.for("whippet.locale")` when it loads (`setFormatLocale`), so the format module never imports
  `node:async_hooks`. In the browser, `document.documentElement.lang`. `"en"` otherwise, matching the layout's
  `html(lang={page.locale ?? "en"})` (0294). Every function takes `{ locale }`.
- **Time zone.** `date` defaults to UTC: the server's and the visitor's zones differ, and the output must match.
- **relativeTime** picks the largest unit whose length fits (year 365 d, month 30 d, week, day, hour, minute,
  second), rounds, and uses `numeric: "auto"` ("yesterday", "now"). `now: null` means now.
- **bytes** uses decimal units through `Intl` unit formatting (`"1.5 MB"`); binary units have no `Intl` names.

An e2e test compares the text the server wrote with the text the browser computes for the same calls.

## `clock`

A built-in store in `whippet-lang/client`, `{ now: number | null }`, kind `"clock"` (like `colorMode`, 0465). The
runtime binds the page's one instance (`clock-store.ts`): `now = Date.now()` every second while the tab is visible,
one interval per page, stopped while hidden. Browser text such as `relativeTime(x, { now: clock.now })` re-runs on each
tick and stops with its component, so nothing leaks. The server renders with `now: null`, which `relativeTime` reads as
the moment of the render.
