# 0362: Leave animations use the morph's removing hook

**Status:** accepted, 2026-12-30. Milestone 9. Amends the "Live updates (morph)" part of
[0353](0353-enter-and-leave-in-the-browser.md).

0353 did not use the `removing` hook of Alpine's morph because, in morph 3.17.6, a keyed element leaving the middle
of a list was detached without calling it, and a skipped removal also skipped the insertion of its replacement. So
the animator let the morph remove elements, then put each one back next to its old siblings and, for a modal
dialog, called `showModal()` again because leaving the document had closed it.

The own morph (0361) calls `removing` for every node it removes, outermost only, before removing it, and leaves the
node in place when the hook returns `false`. `Animator.morphing(root)` now returns `{ removing, after }`:

- `removing(node)`: a shown element with a leave transition gets `inert`, `aria-hidden="true"` and
  `data-w-leaving`, plays its leave and is removed when it ends; the morph leaves it where it was. If nothing plays
  (no box, reduced motion) the attributes come off again and the morph removes it at once.
- `after()`: enters for new or server-unhidden elements, server `show` leaves, and `animate:flip`, as before.

Gone: the put-back step with its parent and sibling bookkeeping, and the modal re-show; a leaving modal simply stays
in the top layer. Unchanged: the next update removes leaving elements at once before it morphs, and a transition
inside a removed `@if` block does not play (the hook is told about the outermost removed node only). The animations
example's browser tests pass unchanged, including the server-removed dialog that scales out on top.
