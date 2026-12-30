---
title: "transition:, in:, out: and animate:flip"
description: "Transition attributes: the built-ins and their options, css, use, animate:flip, the markup they compile to, and their errors."
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="reference/transitions")

Transitions animate an element as it enters and leaves the page. The [Animations guide](/guides/animations) shows them at work; this page lists the exact rules.

## Syntax

| Attribute                                | Meaning                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| `transition:name` or `transition:name={{ ... }}` | A built-in both ways: `fade`, `slide`, `scale`, `fly` or `blur`.    |
| `in:name`, `out:name`                    | Only entering, or only leaving. Not together with `transition:`.            |
| `transition:css="prefix"`                | Enter and leave classes: `prefix-enter-from`, `-enter-active`, `-enter-to`, and the same with `leave`. |
| `transition:use={value}`                 | A custom transition made with `defineTransition` from `whippet-lang/client`. |
| `animate:flip` or `animate:flip={{ ... }}` | Moves an item of a keyed `@for` from its old place to its new one after an update. |

`in:` and `out:` take `css` and `use` too. Transitions go on elements only, never on component calls.

## Options

| Option          | For                      | Default                                  |
| --------------- | ------------------------ | ---------------------------------------- |
| `duration`      | every built-in, `use`, `animate:flip` | 200 ms; for `animate:flip`, √distance × 120 ms up to 400 |
| `delay`         | every built-in, `use`, `animate:flip` | 0                                        |
| `easing`        | every built-in, `use`, `animate:flip` | an ease-out curve, `cubic-bezier(0.33, 1, 0.68, 1)` |
| `reducedMotion` | every built-in, `use`    | `"reduce"`: instant under `prefers-reduced-motion`; `"keep"` plays anyway |
| `axis`          | `slide`                  | `"y"`                                    |
| `start`         | `scale`                  | 0.95                                     |
| `x`, `y`        | `fly`                    | `y: 8` when neither is given; numbers are pixels, text any CSS length |
| `amount`        | `blur`                   | 5 (pixels), or any CSS length as text   |
| `opacity`       | `scale`, `fly`, `blur`   | 0: the opacity it starts from            |

The options are an object literal. Options that use only server values are written into the page as JSON; options that use client state become a function of the component's browser module, evaluated when the transition starts.

## Rendered HTML

::Output(name="reference/transitions")

## Compiled result

::Compiled(name="reference/transitions" part="client")

The browser module imports the animations (`whippet:animate`), so only pages with a transition download them.

## Errors

- [WHIP3017](/errors/whip3017): an unknown transition, or an `animate:` other than `flip`.
- [WHIP3018](/errors/whip3018): a transition on a component call, two transitions for one direction, or `animate:flip` outside a keyed `@for`.
- [WHIP3019](/errors/whip3019): options that are not an object literal, an unknown option, `css` without a quoted prefix, `use` without braces.
- [WHIP5006](/errors/whip5006) (`whippet check`): `transition:use` with a value that is not a `defineTransition` result.
- [WHIP3015](/errors/whip3015): client state choosing a `use` transition, which the server writes.
