# 0350: Transition syntax, built-ins and options

**Status:** accepted, 2026-12-30. Implements the syntax of [0012](0012-animations.md); the details below were decided
while building it.

## Syntax

`transition:name`, `in:name` and `out:name`, each with an optional `={...}` value, and `animate:flip` with optional
`={{ ... }}` options. The parser turns them into two attribute nodes, `Transition` (`direction: "both" | "in" |
"out"`, `name`, `nameSpan`, `value`) and `Animate` (`name`, `nameSpan`, `options`). It checks only the shape: a
name must follow the prefix, and `animate:` takes braces (WHIP2004). Whether the name exists is analysis, so a typo
gets a suggestion. `in:` and `out:` were never real attribute namespaces in HTML, so nothing valid changes meaning.

## Built-ins and defaults

| Built-in | Keyframes, from hidden to shown                                                 | Own options                                        |
| -------- | ------------------------------------------------------------------------------- | -------------------------------------------------- |
| `fade`   | opacity 0 → the element's computed opacity                                      |                                                    |
| `slide`  | height (or width), padding, margin, border widths 0 → computed; overflow hidden | `axis`                                             |
| `scale`  | `scale(start)` added to its own transform, opacity 0 →                          | `start` (0.95), `opacity` (0)                      |
| `fly`    | `translate(x, y)` added to its own transform, opacity 0 →                       | `x`, `y` (`y: 8` when neither is given), `opacity` |
| `blur`   | `blur(amount)` added to its own filter, opacity 0 →                             | `amount` (5px), `opacity`                          |

Every built-in takes `duration` (200 ms), `delay` (0), `easing` (`cubic-bezier(0.33, 1, 0.68, 1)`, an ease-out
cubic) and `reducedMotion` (`"reduce"` or `"keep"`). Svelte's defaults are 400 ms and a `fly` of 0; 200 ms reads as
snappier in a server-driven app, and a `fly` with no offset would only fade. Leaving plays the same keyframes
backwards (`direction: "reverse"`), so the ease-out curve becomes an ease-in, as in Svelte.

Options are an object literal with plain names. Unknown names are WHIP3019 at compile time (with a suggestion);
`whippet check` types the values through `TransitionOptions[name]` from `whippet-lang/client` and drops its own
duplicate "unknown property" report (the mapping role `options`).

## Custom transitions are data

`defineTransition({ keyframes, duration?, delay?, easing?, reducedMotion? })` in `whippet-lang/client` checks that
the definition is plain JSON, copies and deep-freezes it, and marks it with `Symbol.for("whippet.transition")`.
`transition:use={swing}` is evaluated by the server, written as JSON, and played with `element.animate`, so no
function crosses to the browser (decision 0009's rule for stores). `whippet check` proves the value is a
`Transition` (WHIP5006). Choosing a `use` value with client state is WHIP3015: the server writes it.

## Errors

| Code     | When                                                                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WHIP3017 | an unknown transition name, or `animate:` other than `flip`                                                                                                           |
| WHIP3018 | a transition or `animate:` on a component call; `transition:` with `in:`/`out:` (or two of one); `animate:flip` not directly inside a keyed `@for`                    |
| WHIP3019 | options that are not an object literal, unknown or computed option names, `css` without a literal quoted prefix, `use` without braces, a built-in with a quoted value |
| WHIP5006 | (`whippet check`) `transition:use` with a value that is not a `defineTransition` result                                                                               |

Each has a page and failing and fixed samples in the docs. The formatter, the ESLint parser (`WhipTransition`,
`WhipAnimate`, linted options), the TextMate grammar and completion know the new attributes.
