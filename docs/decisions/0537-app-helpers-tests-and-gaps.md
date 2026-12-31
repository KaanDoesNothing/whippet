# 0537: App helpers, tests and gaps

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Closes [0530](0530-app-helpers-script.md) to 0536.

## Tests

- Unit: `packages/whippet/test/client/app-helpers.test.ts` (modifiers, Undo and queue timing, holds, polling waits,
  words),
  `packages/whippet/test/live/app-helpers.test.ts` (the root's `data-w-poll`, refreshes of a polling component, the
  helpers asset and its head tag, the build's source check, `refresh every` parsing, errors and codegen, `pending(action, ...args)`
  compilation), and `refresh.test.ts` in the Prettier and ESLint plugins.
- Browser: `examples/todo/test/app-helpers.e2e.ts` on the todo example's new `/helpers/tasks`, `/helpers/feed` and
  `/helpers/contact` pages, under the example's Content Security Policy: a live page without helpers loads no
  helpers script; an optimistic toggle with a forced server
  failure rolls back; Undo within the window keeps the row and returns focus; without Undo the row is removed;
  load more from the keyboard keeps focus and announces, scrolling loads, the last page removes the button; a draft
  survives a reload without the password and is cleared by a successful submit and kept by a refused one; polling
  stops while the tab is hidden and refreshes when it is visible; two actions queued with `context.setOffline` are
  sent in order when the connection returns.
- The browser modules have no unit tests of their own: Bun has no DOM, and a DOM library would be a new dependency
  (as 0361 says for the morph). Their pure parts are unit tested; the rest is covered by the browser tests above.

## Gaps

- The runtime grows by 190 bytes gzipped (0530); the baseline is not raised.
- A helper that only appears after a morph, on a page whose first HTML used none, finds no script (0530).
- `pending(action, ...args)` matches all the arguments, not a prefix (0531).
- The Undo toast uses the toast region of 0513 directly (`mountToasts`, `h`, `motion`); if that module gains an
  action button, Undo should use it.
- A `queue` of actions is not persisted across reloads (by design, 0536).
- No DevTools tab shows queued or delayed calls yet.
