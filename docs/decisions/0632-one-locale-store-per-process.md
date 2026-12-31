# 0632: One request-locale store per process

**Status:** accepted, 2026-12-31. Extends [0512](0512-formats-and-clock.md) and [0293](0293-t-in-templates.md).

## The problem

`whippet-lang/format` reads the request's locale through a hook on `globalThis` that `i18n/context.ts` sets when it
loads, reading its own `AsyncLocalStorage`. A second copy of that module in the same process, such as the bundled
copy inside a built `dist/server.js` loaded next to the package, set the hook again to read _its_ store. From then
on, `withLocale` of the first copy set a locale the hook never saw, and `number()` formatted German pages in
English. The unit suite showed it: `format.test.ts` failed only when a CLI test had loaded a built server before it.

## Decision

The store lives under `Symbol.for("whippet.i18n.locale-store")`: the first copy creates it, every later copy uses
it. Whichever copy set the hook last, it reads the locale every copy's `withLocale` sets. Nothing changes for an
app with one copy.
