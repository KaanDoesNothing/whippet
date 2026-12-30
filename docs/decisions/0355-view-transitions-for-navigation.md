# 0355: Page swaps through the View Transitions API

**Status:** accepted, 2026-12-30. Part of [0012](0012-animations.md) and [0011](0011-navigation-spa-effect.md).
Checked against MDN's `Document.startViewTransition` (`updateCallbackDone`, `finished`, duplicate names skip the
transition but still run the update).

With `navigation` on, the swap (body, head merge, scroll and focus) runs inside `document.startViewTransition`
when the browser has it and the visitor did not ask for reduced motion; otherwise exactly as before. The navigation
script waits for `updateCallbackDone`, not for the animation, so `whippet:navigated` fires as soon as the new page
is in place. Scroll and focus are set inside the update, so they are part of the new picture.

`data-transition-name="hero"` on elements of both pages pairs them: the script sets `view-transition-name` through
the CSSOM (allowed by a strict `style-src`) on the old page before the transition and on the new page inside the
update, skipping invalid and repeated names, and removes the names when the transition finishes, so no copy of a
page kept for back and forward carries them.

Cost: 218 bytes gzipped on the navigation script (0352's table), inside its 10% limit.

## To raise

0012 turns view transitions on with navigation, with no option to turn them off. The default cross-fade is
unobtrusive and CSS (`::view-transition-old(root)`, `::view-transition-new(root) { animation: none }`) disables
it per site; a `navigation: { viewTransitions: false }` option would add a field to the settings tag (0311). Not
added until asked for.
