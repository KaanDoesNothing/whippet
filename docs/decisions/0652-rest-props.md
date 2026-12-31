# 0652: Rest props: `...attrs` in `@props`

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md). **New syntax.**

## Problem

shadcn/ui components pass every other prop to their element (`{...props}`), so `Input(name="email" required)` and
`Button(aria-label="Close")` just work. In Whippet a call with an undeclared prop is WHIP5002, so a component had to
declare every attribute it might receive.

## Decision

- **Syntax:** a line `...name` in `@props` (one per component, a name alone, no type and no default). It collects
  every attribute of the call that is not a declared prop. Its type is `Readonly<Record<string, unknown>>`; it is
  read like any prop and spread on an element with the existing `{...attrs}`.
- **Types:** with a rest prop, the props type gains `readonly [attribute: string]: unknown`, in the compiled module,
  the shadow and the `.d.whip.ts` declarations, so `whippet check` accepts any attribute at the call and still
  checks the declared ones. Without one, an unknown attribute stays WHIP5002.
- **Compiled code:** the rest element is destructured last (`const { a, class: className, ...attrs } = $props`),
  wherever its line is.
- **Security is the spread's (0021):** names are checked, `on*` and other executable attributes are refused at
  render time, URLs and styles are checked as for any attribute.
- **Errors:** `...` without a name, or with a type, and a second rest line are WHIP2008 with a suggestion.
- **Tooling:** the formatter prints `...name`; the grammar scopes `...` as the spread operator and the name as a
  prop; the ESLint parser declares the name so `no-unused-vars` and scope rules see it.

## Limits

Handlers and bindings (`on:`, `bind:`) on a component call are still refused; they need the event forwarding
designed in 0669. Content and attributes reach the element; behaviour does not.
