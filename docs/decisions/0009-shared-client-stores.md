# 0009: Shared client stores

**Status:** accepted, 2026-12-30. The user asked whether Whippet has global state and agreed to add it in
milestone 6, where client state is built. The design details below were decided by Claude.

## Context

State today is scoped on purpose: per request (`context`), per user (sessions), per page (`@route`), and per
component (`@server` in its snapshot, `@client` in its own scope; the brief says names must not leak between
nested components). Apps still need a few values that several components in one page share in the browser: a
cart count in the header and a cart drawer, a theme, an open sidebar, a toast queue.

## Decision

A **store** is named, JSON-serializable data declared once in a TypeScript module and used explicitly by the
components that need it. Nothing becomes global by accident.

```ts
// app/stores/cart.ts
import { store } from "whippet-lang/client";

export const cart = store("cart", { items: [] as { id: number; name: string }[] }, { persist: "session" });
```

```pug
@import { cart } from "../stores/cart"

@client
  store cart
  state open = false

button(type="button" on:click={open = !open}) Cart ({cart.items.length})
```

- **Opt-in per component:** the `store name` line in `@client` declares that the imported binding is a store. Only
  then may browser code read it, and handlers assign to it (`cart.items = [...cart.items, item]`). Every other
  imported value in browser code is still the brief's compile error, and the compiler checks that the import
  really is a `store(...)` call through `whippet check`.
- **Data only:** stores hold JSON values, no functions, so the milestone 9 runtime needs no `eval`.
- **One instance per page:** every component that declares the same store shares it, including islands and live
  components on the page. It lives outside the components' DOM, so morphing after a live action never resets it.
- **Server rendering:** the server renders with the store's initial value. With `persist: "session"` or
  `"local"` the browser restores the saved value on load; expressions that depend on it should use `show` (no
  flash) rather than `@if`, and the docs say so.
- **Talking to the server:** a store never reaches the server by itself. Pass what an action needs as an argument
  (`checkout(cart.items)`), where the action's `t` schema validates it like any other input.
- **Not shared between users or tabs** beyond what `localStorage` gives. Shared server-side state across users
  is the application's database.

## Consequences

- New syntax: the `store name` line inside `@client`. Recorded here so it is not a silent change to the brief.
- New entry point `whippet-lang/client` (browser-safe, data only).
- Tests in milestone 6: sharing between sibling components and islands, isolation from same-named `state`,
  persistence, survival across morphs, and that a non-store import in browser code is still an error.
