---
title: Client state
description: "@client state, show, handlers in the browser, modal dialogs, islands around live components, and why no unsafe-eval is needed."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

Some state only matters in the browser: whether a panel is open, which tab is selected, a dialog. `@client` holds it. The server renders its initial value, so the page is right before any script runs, and the browser takes over from there without asking the server.

## Declare client state

```pug
@client
  state open = false

button(type="button" aria-expanded={open} on:click={open = !open}) Details
div(show={open})
  p Shown in the browser, without a request.
```

- The initial expression runs once on the server and is sent to the browser as JSON, so it must be JSON data.
- A handler (`on:click={...}`) always runs in the browser. Several statements are separated by `;`, and `$event` is the DOM event.
- An attribute or text that mentions client state runs in the browser too. Everything else still runs on the server.
- Each component has its own client state. Names never leak between nested components.

## Show and hide without a flash

`show={...}` writes the `hidden` attribute. The server writes the initial value, so a closed panel is closed from the first paint, before the script has loaded. The runtime's stylesheet makes `hidden` win over your own `display` rules.

Server-only control flow (`@if`, `@for`) cannot use client state: the server would never render the other branch. The compiler stops you and suggests `show`.

## Server values in browser code

A server value used in browser code is **captured** while the page renders, as JSON of the exact path you wrote. `on:click={pick(user.id)}` sends the id, never the `user` object. Calling an action of a live component from a handler sends a request whose arguments are evaluated in the browser.

## Modal dialogs

`dialog(modal ...)` opens with the browser's own `showModal()` when it is inserted or shown, so focus moves into it, the rest of the page is inert, and Escape closes it. When it closes or is removed, focus goes back to the element that opened it.

```pug
@client
  state confirm = false

button(type="button" on:click={confirm = true}) Empty the cart
dialog(modal show={confirm} on:close={confirm = false} aria-labelledby="confirm-title")
  h2#confirm-title Empty the cart?
  button(type="button" on:click={confirm = false}) Keep it
```

::Callout(title="Add on:close to a dialog driven by show" tone="warning")
  Escape closes the dialog in the browser, but cannot know which state opened it. `on:close={confirm = false}` puts the state back, so the next click opens it again.

## Islands around live components

A component with only `@client` is an **island**. The server never re-renders it, so it may contain live components. When an action updates the live component inside, its morph never resets the island's state, and the island's state never touches the live component. A live component can have `@client` state of its own too: it survives every morph of that component.

The todo example has a page that does all of this. Its shop is an island with a panel, a modal dialog and the live task list inside:

::Snippet(file="examples/todo/app/components/Shop.whip")

## No eval, and a strict policy works

Browser code is compiled to plain functions when the template compiles and shipped in one content-hashed script per page, linked by `@whippetHead` only on pages that need it. Nothing is evaluated from strings, so a Content Security Policy without `'unsafe-eval'` works, and the live roots no longer use inline styles. The todo example turns on such a policy:

::Snippet(file="examples/todo/whippet.config.ts")

URL attributes set from browser code (`href`, `src`, `action`, `formaction`, `srcset`, ...) go through the same allow list as on the server: `javascript:` becomes a link that goes nowhere.

To share state between components, use a [shared store](/guides/shared-stores).
