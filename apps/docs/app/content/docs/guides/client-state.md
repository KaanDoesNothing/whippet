---
title: Client state
description: "@client state, show, handlers in the browser, modal dialogs, islands around live components, and why no unsafe-eval is needed."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

Some state only matters in the browser: whether a panel is open, which tab is selected, a dialog. `@client` holds it. The server renders its initial value, so the page is right before any script runs, and the browser takes over from there without asking the server.

::Sample(name="reference/client")

## How it works

### Declare client state

- The initial expression runs once on the server and is sent to the browser as JSON, so it must be JSON data.
- A handler (`on:click={...}`) always runs in the browser. Several statements are separated by `;`, and `$event` is the DOM event. `$event.currentTarget` is the element the `on:` attribute is written on, as with a listener of its own, even though Whippet listens once on the component; `$event.target` is the element the event started on, which may be inside it. Read `currentTarget` before any `await`: once the handler has returned it is the browser's value again. To reach an element around the one the event started on, use `$event.target.closest(".item")`. `dispatch("name", detail)` sends an event from the component's root to handlers on its call ([events and bindings](/reference/composition#events-and-bindings-on-calls)).
- An attribute or text that mentions client state runs in the browser too. Everything else still runs on the server.
- Each component has its own client state. Names never leak between nested components.

### Show and hide without a flash

`show={...}` writes the `hidden` attribute. The server writes the initial value, so a closed panel is closed from the first paint, before the script has loaded. The runtime's stylesheet makes `hidden` win over your own `display` rules.

`@if`, `@for` and `@match` on client state render in the browser, in components with `@client`: the server renders the first state, and the browser renders the block again when the state changes (see Fetching data in the browser). `show` is lighter when only the visibility changes.

### Server values in browser code

A server value used in browser code is **captured** while the page renders, as JSON of the exact path you wrote. `on:click={pick(user.id)}` sends the id, never the `user` object. Calling an action of a live component from a handler sends a request whose arguments are evaluated in the browser.

### Modal dialogs

`dialog(modal ...)` opens with the browser's own `showModal()` when it is inserted or shown, so focus moves into it, the rest of the page is inert, and Escape closes it. When it closes or is removed, focus goes back to the element that opened it. `show` on a modal dialog opens and closes it instead of writing `hidden`, since the browser already hides a closed dialog.

::Sample(name="reference/dialog")

::Callout(title="Add on:close to a dialog driven by show" tone="warning")
  Escape closes the dialog in the browser, but cannot know which state opened it. `on:close={confirm = false}` puts the state back, so the next click opens it again.

### Islands around live components

A component with only `@client` is an **island**. The server never re-renders it, so it may contain live components. When an action updates the live component inside, its morph never resets the island's state, and the island's state never touches the live component. A live component can have `@client` state of its own too: it survives every morph of that component.

The todo example has a page that does all of this. Its shop is an island with a panel, a modal dialog and the live task list inside:

::Snippet(file="examples/todo/app/components/Shop.whip")

To share state between components, use a [shared store](/guides/shared-stores).

## Options

| Syntax | What it does | Example |
| --- | --- | --- |
| `@client` lines | Declare state that lives in the browser, with an initial value from the server | `open = false` |
| `show={...}` | Writes `hidden` from a condition, on the server first and then in the browser | `show={open}` |
| `on:event={...}` | A handler that runs in the browser, with `$event` | `on:click={open = !open}` |
| `dialog(modal)` | Opens with `showModal()` when inserted or shown | `dialog(modal show={confirm})` |

## Security

### No eval, and a strict policy works

Browser code is compiled to plain functions when the template compiles and shipped in one content-hashed script per page, linked by `@whippetHead` only on pages that need it. Nothing is evaluated from strings, so a Content Security Policy without `'unsafe-eval'` works, and the live roots no longer use inline styles. The todo example turns on such a policy:

::Snippet(file="examples/todo/whippet.config.ts")

URL attributes set from browser code (`href`, `src`, `action`, `formaction`, `srcset`, ...) go through the same allow list as on the server: `javascript:` becomes a link that goes nowhere.

## Limits

- The initial value of client state must be JSON data.
- `@let`, `@html` and props still run on the server only; the compiler stops you there and suggests `show`.
- Escape closes a modal dialog without knowing which state opened it; add `on:close` (see above).
