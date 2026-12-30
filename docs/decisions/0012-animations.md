# 0012: Built-in animations

**Status:** accepted, 2026-12-30. The user asked for "our own animations support". This adds template syntax
that is not in the brief, recorded here so it is not a silent change. Built as recorded in
[0350](0350-transition-syntax-and-options.md) to [0357](0357-animations-example-and-tests.md).

## Decision

Animations are declared on elements with a `transition:` attribute prefix, in the same family as `on:`, `bind:`
and `style:`, plus `animate:flip` for keyed lists. They run in the browser only, through the Web Animations API
(`element.animate`), so they need no inline styles or `eval` and work under a strict Content Security Policy.

```pug
p.notice(show={open} transition:fade)
.toast(show={toast !== ""} transition:fly={{ y: 16, duration: 200 }})
ul
  @for item in items key item.id
    li(transition:slide animate:flip) {item.name}
dialog(modal transition:scale)
```

- **Built-ins:** `fade`, `slide` (height), `scale`, `fly` (`x`, `y`), `blur`, each with `duration`, `delay` and
  `easing` options; separate `in:` and `out:` prefixes when entering and leaving should differ.
- **Class-based:** `transition:css="toast"` applies `toast-enter-from`, `toast-enter-active`, `toast-enter-to` and
  the matching `leave` classes, so Tailwind or hand-written CSS can define the animation.
- **Custom:** `transition:use={wiggle}` with a function from a module (data only: it returns keyframes and timing,
  `defineTransition({ keyframes, duration, easing })` in `whippet-lang/client`), allowed in browser code like
  stores (decision 0009).
- **When they run:** `show` toggling; elements added or removed by a live update's morph (`@if`, `@for` items);
  islands' client `@if`-like toggles through `show`; dialogs opening and closing; and, with `navigation`, page
  swaps through the View Transitions API when the browser has it (`data-transition-name` pairs elements across
  pages). A leaving element stays in the DOM until its animation ends; a new update cancels it cleanly.
- **Lists:** `animate:flip` moves keyed `@for` items smoothly to their new positions after a morph.
- **Accessibility:** `prefers-reduced-motion: reduce` turns every animation into an instant change, unless an
  element opts in with `transition:fade={{ reducedMotion: "keep" }}` for non-moving effects.
- **Server output:** unchanged apart from data attributes; pages without browser code still ship no JavaScript.
