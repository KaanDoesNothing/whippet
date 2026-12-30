# 0361: The runtime's own DOM morph replaces @alpinejs/morph

**Status:** accepted, 2026-12-30. Milestone 9. Replaces the morph half of [0190](0190-browser-runtime.md).

## `src/client/morph.ts`

`morph(from, to, hooks)` patches the attributes and children of `from` into those of `to`, reusing every node that
still matches; `to` is used up (new nodes are moved from it, not copied). Children are matched in one pass behind a
cursor, and everything before the cursor is final:

- An element with a key (`data-w-key`, else a non-empty `id`) matches only the element with the same key and tag,
  wherever it stands among its siblings, and is moved into place. A key whose tag changed is replaced.
- Other nodes (text, comments, unkeyed elements) match by position when they have the same kind and tag. When the
  node at the cursor does not fit but the one after it does (and the cursor's node does not fit the next new node),
  the cursor's node was removed: it goes and the rest are kept. Removing a paragraph or an error message therefore
  keeps the fields after it, with their focus and typed text.
- A keyed old node that no new node wants is removed as soon as the cursor reaches it, so it is removed (or kept,
  below) where it stands. Keyed nodes still waiting for their match are skipped, never reused for another node.
- Moves use `parent.moveBefore()` where the browser has it (Chromium 133 and later), which keeps focus, selection,
  a modal dialog's top layer and running animations; elsewhere `insertBefore`.
- A `template`'s content is replaced, not patched.

Hooks: `updating(from, to)` before an element takes the attributes of `to` (the live runtime keeps an open dialog's
`open` and a running class-based transition's classes there, as before); `added(node)`; `moved(element)`; and
`removing(node)`, which may return `false` to keep the node where it stands while the caller removes it later
(0362). Focus, selection, scroll positions and values typed since the request are still restored by `preserve.ts`
around the morph, unchanged.

## Tests in Chromium, not a test DOM

Bun has no DOM. A DOM library (happy-dom, jsdom) would be a new test dependency and behaves like no real browser
around focus, selection, dialogs and `moveBefore`, which are what the morph exists for. `test/client/morph.e2e.ts`
bundles the morph with `Bun.build` into a blank Chromium page (`test/client/morph-entry.ts` puts it on `window`)
and checks: attributes and text patched in place; the root's attributes; keyed moves with the `moved` hook; `id`
keys; a keyed tag change; an unkeyed removal and insertion in the middle keeping the elements after them; a nested
mixed tree ending exactly as the new HTML; `removing` keeping a leaving item between its neighbours; `updating`
keeping a modal open; a focused field keeping focus, selection and typed text; a focused field in a moved keyed row
keeping focus; and a scrolled element keeping its position. It runs first in `bun run e2e`. Every existing browser
suite (todo, runtime, client, islands, navigation, animations, admin, playground, docs) also passes on it.
