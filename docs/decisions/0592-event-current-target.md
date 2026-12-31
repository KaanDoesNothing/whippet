# 0592: `$event.currentTarget` is the element the handler is written on

**Status:** accepted, 2026-12-30. Fixes gap 3 of [0529](0529-ui-kit-tests-and-gaps.md); refines
[0272](0272-client-runtime-behavior.md).

## Problem

Handlers are delegated (0272): one listener per event name sits on the component's root, and the runtime finds the
elements with `data-w-on` on the event's path. So `$event.currentTarget` was the root in every handler, where a
reader of `on:click` on a `button` expects the button, as with `addEventListener` on it. The UI kit hit this.

## Options

1. Document it and point to `$event.target.closest(...)`.
2. A new name such as `$element`: new template syntax, against the conventions.
3. Make `currentTarget` the element while the handler runs.

## Decision

Option 3. Around each handler call the runtime defines an own `currentTarget` getter on that event object, returning
the element, and deletes it when the handler returns or throws (`withCurrentTarget` in `client/handlers.ts`). The
browser's accessor is on `Event.prototype` and is not `[LegacyUnforgeable]`, so the own property shadows it and
deleting it restores it.

- Nothing else changes: listeners stay on the root, `.self` still compares `target`, and other listeners of the same
  event (another root's, the app's own) see the browser's value, since the property exists only during the call.
- `.window` handlers see their element too, not `window`: one rule for every `on:`.
- Debounced and throttled handlers see their element when they finally run, where the browser would say `null`.
- After an `await` inside a handler, `currentTarget` is the browser's value again (`null` once the dispatch is
  over), as it would be with a listener of its own. The guide says to read it first.
- An event object that cannot take the property (frozen) keeps the browser's value; the handler still runs.

The client-state guide and the `on:` reference say what `currentTarget` and `target` are, and show
`$event.target.closest(...)` for an element around the one the event started on.

## Tests

`packages/whippet/test/client/current-target.test.ts`, with Bun's `Event` and `EventTarget`: the element during the
call and the listener's target before and after, restoring after a throw, and a frozen event. The delegation path
itself is exercised by the existing browser suites; no new e2e case was added.
