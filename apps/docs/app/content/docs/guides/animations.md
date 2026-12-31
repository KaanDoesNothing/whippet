---
title: Animations
description: "transition:fade, in: and out:, CSS classes, your own keyframes, animate:flip for lists, animated dialogs and page swaps, and reduced motion."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

Elements can fade, slide, scale, fly or blur as they appear and disappear, list items can move smoothly to their new places, and page swaps can cross-fade. You write one attribute; the browser does the rest with the Web Animations API, so no animation code is evaluated and a strict Content Security Policy keeps working.

::Sample(name="guides/FadeIn")

`transition:fade` plays when the element appears and, backwards, when it disappears.

## How it works

### Enter and leave

An element appears or disappears when:

- `show={...}` changes in the browser;
- a live update adds or removes it, in an `@if` or as an item of a `@for`, or the server changes a `show` that uses only server values;
- a modal dialog opens or closes (see below).

What the page loads with never animates: the first picture is the server's. A leaving element stays on the page until its animation ends. If the state changes back while it runs, the animation turns around from where it is, so clicking quickly never stacks animations or leaves an element behind.

`in:` animates only entering and `out:` only leaving, so the two may differ. `transition:` is both; an element has either `transition:` or `in:` and `out:`, never both.

### Lists that move

::Sample(name="guides/Queue")

In a live component, `transition:slide` on the items of a `@for` makes new items slide in and removed ones slide out. `animate:flip` moves the items that stay from where they were to where they are, after any update: an item removed above them, a new sort order, a reversed list. It needs a keyed `@for` and goes on the element directly inside the loop ([WHIP3018](/errors/whip3018)), because only the key says which element is which item. By default a move takes longer the farther it goes, up to 400 ms; `animate:flip={{ duration: 200 }}` fixes it.

A removed item is kept, inert and hidden from screen readers, until it has slid out. The next update removes it at once.

### CSS classes, such as Tailwind

`transition:css="toast"` uses your own CSS instead of a built-in. Entering adds `toast-enter-from` and `toast-enter-active`, then swaps `toast-enter-from` for `toast-enter-to` once the browser has the starting style, and removes the classes when the CSS transition or animation ends. Leaving does the same with `leave`. These are the class names Vue uses.

::Sample(name="guides/Toast")

```css
.toast-enter-active,
.toast-leave-active {
  transition: opacity 300ms, transform 300ms;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(0.5rem);
}
```

With Tailwind, put the utilities in those classes with `@apply`, or write them in your stylesheet as above. The end is the element's own `transitionend` or `animationend` of its longest transition, or a timer for that duration when no event comes.

### Your own transition

A custom transition is data: Web Animations keyframes from hidden to shown, and timing. Declare it once with `defineTransition` from `whippet-lang/client`:

::Snippet(file="guides/transitions.ts")

::Sample(name="guides/Swing")

The server writes the keyframes into the page as JSON, and the browser plays them forwards to enter and backwards to leave. `whippet check` proves that the value is a `defineTransition` result ([WHIP5006](/errors/whip5006)).

### Dialogs

::Sample(name="guides/AnimatedDialog")

A modal dialog with a transition plays it, with a fading backdrop, when it opens and when it closes: with `show`, on Escape (unless a handler keeps it open with `on:cancel.prevent`), and when a live update removes it, in which case it fades out on top before it goes and focus returns as usual. `scale` is the usual choice.

### Page swaps

With [navigation](/guides/navigation) on, each page swap runs inside the browser's View Transitions API, which cross-fades from the old page to the new one. Mark an element on both pages with the same `data-transition-name="hero"` and the browser morphs one into the other.

### Reduced motion

When the visitor's system asks for less motion (`prefers-reduced-motion: reduce`), every transition, `animate:flip` and page swap is instant. A built-in that does not move, such as a fade, may opt out with `reducedMotion: "keep"`, as in `transition:fade={{ reducedMotion: "keep" }}`.

The animations example in the repository shows every part of this under a strict Content Security Policy:

::Snippet(file="examples/animations/app/components/Panel.whip")

## Options

| Transition | What changes                                                              | Its own options              |
| ---------- | ------------------------------------------------------------------------- | ---------------------------- |
| `fade`     | opacity from 0                                                            |                              |
| `slide`    | height (or width) from 0, with padding, margin and border, clipped        | `axis: "y"` or `"x"`         |
| `scale`    | size from 0.95 and opacity from 0                                         | `start`, `opacity`           |
| `fly`      | position from 8 pixels below and opacity from 0                           | `x`, `y`, `opacity`          |
| `blur`     | blur from 5 pixels and opacity from 0                                     | `amount`, `opacity`          |

Every built-in also takes `duration` (milliseconds, 200 by default), `delay`, `easing` (any CSS easing; an ease-out curve by default) and `reducedMotion`. A transition ends where your own CSS puts the element, its opacity, transform and size included. Options are an object literal in braces; each value may be any expression, including client state:

::Sample(name="guides/Flyer")

The options are checked by name when the template compiles ([WHIP3019](/errors/whip3019)) and by type in `whippet check`.

## Security

No animation code is evaluated: built-ins and `defineTransition` keyframes are data the runtime plays. Page swap names are set through the CSSOM while the swap runs, so a strict `style-src` is fine.

## Limits

- A dialog closed by `form method="dialog"` closes at once, without its transition.
- Browsers without the View Transitions API swap pages at once, as before.

::Callout(title="What ships to the browser" tone="note")
  Pages with a transition get its code (about 3 kB compressed) in their own client script, linked by `@whippetHead`; the shared runtime only grows by the few lines that call it. Pages without browser code still ship no JavaScript.
