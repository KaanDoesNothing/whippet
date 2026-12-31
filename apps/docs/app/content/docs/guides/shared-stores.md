---
title: Shared stores
description: "One piece of browser state for several components: store() from whippet-lang/client, the store line in @client, persistence and morphs."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

[Client state](/guides/client-state) belongs to one component. When several components on a page need the same value (a cart count in the header and the cart itself, a theme, an open sidebar), declare a **store**. A store is named JSON data in a TypeScript module:

::Snippet(file="examples/todo/app/stores/cart.ts")

## How it works

### Declare a store

`store(name, initial, options)` comes from `whippet-lang/client`, which is safe in the browser and on the server. On the server it is frozen, because the module is shared by every request.

### Use it in a component

Import it, then name it on a `store` line in `@client`. Only then may browser code read it and handlers assign to its fields. Nothing becomes global by accident.

::Snippet(file="examples/todo/app/components/CartBadge.whip")

Every component that declares the same store shares **one instance per page**, islands and live components included. It lives outside the DOM, so a live component's update never resets it. Assign to its fields (`cart.items = [...cart.items, item]`), not to the store itself.

::Callout(title="Persisted values arrive after the first paint" tone="note")
  The server renders with the store's initial value; the browser restores a saved value when the page loads. Text that depends on the store updates then. Use `show` rather than `@if` for what depends on it, so nothing has to be rendered twice.

### Stores and the server

A store never reaches the server by itself. Pass what an action needs as an argument, as in `checkout(cart.items)`, where the action's `t` schema checks it like any other input.

## Options

| Option | Effect |
| --- | --- |
| none | Every page load starts from `initial`. |
| `persist: "session"` | Saved in `sessionStorage`: kept across reloads of the same tab. |
| `persist: "local"` | Saved in `localStorage`: kept across tabs and visits on this device. |

## Security

A store lives in the browser, so the visitor can read and change it. The server never trusts it: an action that receives a store value checks it with its `t` schema like any other input.

## Limits

- The initial value must be a JSON object: no functions, dates or class instances.
- Stores are not shared between users, and between tabs only as far as `localStorage` goes: state shared by users belongs in your database.
