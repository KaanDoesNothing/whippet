# 0353: Enter and leave in the browser

**Status:** accepted, 2026-12-30. Part of [0012](0012-animations.md). Checked against MDN (`Element.animate`,
`Animation.reverse`, `fill`, `composite`, `pseudoElement`), Vue's `<Transition>` class sequence and Svelte's
transition and `animate:flip` behaviour. "Live updates (morph)" amended by [0362](0362-animations-use-the-morph-hook.md):
leaves now use the own morph's `removing` hook.

## Web Animations

Built-ins and `use` play with `element.animate(keyframes, { duration, delay, easing, fill: "both", direction })`.
`fill: "both"` holds the hidden state during a delay and after a leave, until the runtime hides or removes the
element in the same frame; the animation is then cancelled, so nothing stays applied. An easing the browser refuses
falls back to the default. Nothing writes the `style` attribute, so `style-src 'self'` is enough.

## Cancelling and reversing

One running transition per element. A change in the same direction keeps it; a change back reverses it from
where it is (`Animation.reverse()`) when both directions are one `transition:` with the Web Animations API, so seven
quick clicks run one animation, never seven. Otherwise (`in:` and `out:` differ, or CSS classes) the running one is
stopped and the new one starts. A stopped leave never calls its "done", so a reversed leave never hides an element
that is shown again.

## `show`

The first `show` of an element only records its state: what the page loads with does not animate (Svelte's
`intro: false`). Applied again with the same value (after a morph wrote the server's `hidden`), it keeps a leaving
element visible. An element without a box (inside a hidden parent, a closed dialog) changes at once.

## Live updates (morph)

Alpine morph's `removing` and `adding` hooks are **not** used: in morph 3.17.6 a keyed element that leaves the
middle of a list is detached with `replaceWith` without calling `removing`, and skipping a removal in
`swapElements` also skips the insertion of its replacement. Instead, before the morph the animator records every
element with a transition (parent, siblings, whether it was shown) and the positions of `[data-w-flip]` elements;
after the morph:

- an element that left the document while shown, and whose parent stayed, is put back where it was with `inert`,
  `aria-hidden="true"` and `data-w-leaving`, plays its leave and is removed. The next update removes any such element
  at once before it morphs, so a key never appears twice and nothing is left behind;
- an element that is new, or that the server unhid (`show` with server values only), plays its enter in a
  microtask, after the runtime opened any inserted modal;
- an element the server hid plays its leave before `hidden` is set again.

Transitions are local in one direction: a new element plays its enter even inside a new parent, but a leave plays
only for an element whose own parent stays (a removed `@if` block takes its contents with it). The guide says to put
the transition on the outermost element that comes and goes.

## CSS classes

Vue's names and order: add `-enter-from` and `-enter-active`, force a style computation, swap `-from` for
`-enter-to`, end, remove both. The end is the element's own `transitionend`/`animationend` once the longest
`delay + duration` (computed from its styles) has nearly passed, or a timer at that time plus 50 ms; a property that
does not change fires no event. A morph during the transition keeps the classes (morph's `updating` hook).

## Reduced motion

`matchMedia("(prefers-reduced-motion: reduce)")` is read at each start: instant changes, no `animate:flip`, no view
transitions, no CSS classes; built-ins and `use` with `reducedMotion: "keep"` still play.
