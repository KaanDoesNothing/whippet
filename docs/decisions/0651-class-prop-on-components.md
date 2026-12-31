# 0651: `class` and `for` as props of a component

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

## Problem

shadcn/ui components take `className` and merge it into their own classes. In Whippet, callers write `class`, as on
elements, but a prop named `class` compiled to `const { class = ... } = $props`, which is a syntax error, and `for`
the same.

## Decision

- A component may declare `class` (and `for`) in `@props`. **Callers write `class="..."`; the component reads it as
  `className`** (`for` as `htmlFor`), the names React and the DOM use. No new syntax: the compiler destructures
  `class: className`, in the compiled module, the shadow TypeScript, the live and client name tables and the ESLint
  parser's virtual code (`propLocal` in `compiler/props.ts`). The props type keeps the name `class`.
- `className` is then an ordinary local name: a component that reads it without declaring `class` gets the usual
  unknown-name error from `whippet check`.

## Not chosen

- **A rename syntax in `@props`** (`class as className: string`, as Svelte 5 destructures): new syntax for two names.
- **A prop named `className`**, which works today: callers would write `className=` on components and `class=` on
  elements, and one attribute would have two spellings.
- **Class fall-through to the root element** (Vue): a component may have several roots, and which element gets the
  class should be visible in the component.
