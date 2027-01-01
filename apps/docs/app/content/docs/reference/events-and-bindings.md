---
title: "on:, bind: and pending"
description: "Event handlers and their modifiers, two-way bindings to client and server state, and pending()."
imports:
  Compiled: ../../../components/Compiled.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="reference/events")

## on:event

`on:event.modifier.modifier={statements}` runs the statements in the browser when the element fires `event`.

- Several statements are separated by `;`.
- `$event` is the DOM event. `$event.currentTarget` is the element the handler is written on (with `.window` too) while the handler runs, and `$event.target` the element the event started on. `whippet check` types `currentTarget` as that element, so `on:change={pick($event.currentTarget.value)}` on a `select` needs no cast.
- A handler may assign client state and store fields, and call the component's actions. Calling an action sends a request; its arguments are evaluated in the browser.
- It cannot call imported functions ([WHIP3010](/errors/whip3010)) or assign server state ([WHIP3009](/errors/whip3009)). Change server state in an action.

| Modifier | Effect |
| --- | --- |
| `prevent` | Calls `preventDefault()`: a form does not submit, a link does not navigate |
| `stop` | Calls `stopPropagation()` |
| `once` | Runs the handler once |
| `self` | Runs only when the event's target is the element itself |
| `window` | Listens on `window`, for example `on:keydown.window`, or for an event another component dispatched |
| `debounce.300ms` | Runs after 300 ms without another event |
| `throttle.300ms` | Runs at most once per 300 ms |
| `undo`, `undo.10s` | Waits five seconds (or the time given) with an Undo toast before the action is sent. See [Optimistic updates and Undo](/guides/optimistic-updates) |
| `queue` | While the server cannot be reached, the action waits and is sent when the connection is back, in order. See [Offline queue](/guides/offline) |
| a key name | For keyboard events: `KeyboardEvent.key` in kebab case (`enter`, `escape`, `arrow-down`, `page-up`, `a`), plus `space` and `esc`. System keys `ctrl`, `shift`, `alt`, `meta` and `mod` (Cmd on Apple platforms, Ctrl elsewhere) combine with them: `on:keydown.window.mod.k`. All must match. `question` is `?`. See [Keyboard shortcuts](/guides/keyboard-shortcuts). |

A plain `onclick="..."` attribute with a dynamic value is [WHIP4001](/errors/whip4001). Use `on:click`.

`on:` also works on a component call, and `dispatch("name", detail)` in a handler sends an event from the component: see [events and bindings on calls](/reference/composition#events-and-bindings-on-calls).

## bind:

::Sample(name="reference/bind")

`bind:value` (inputs, text areas, selects) and `bind:checked` (checkboxes) keep a field and a state in step.

- On **client state**, every input updates the state at once.
- On **server state**, the state needs a `t` schema ([WHIP3011](/errors/whip3011)). The value is sent with the next action, not on every key press, and the server checks it against the schema. A value that does not match answers 422.
- Fields of an object state can be bound, as in `bind:value={form.name}`, when the schema describes them.
- On a **component call**, `bind:prop` passes the prop and follows the component's `propchange` event: see [events and bindings on calls](/reference/composition#events-and-bindings-on-calls).

## pending

`pending(add)` is true in the browser while the action `add` runs, and `pending()` while any action of the component runs. The server renders both as `false`. Use them to disable a button or to set `aria-busy`. In the [@server sample](/reference/server), `button(type="submit" disabled={pending(add)})` compiled to `disabled` set from `false`, plus `data-w-pending="disabled:add"`, which the runtime reads.

With arguments after the name, `pending(toggle, todo.id)` is true while a call of `toggle` with exactly these arguments waits or runs, which shows a change before the server answers and undoes it when the server refuses. See [Optimistic updates and Undo](/guides/optimistic-updates).

## Compiled result

The handlers above became functions of the component's browser module. The modifiers stay data in `data-w-on`, which the runtime reads:

::Compiled(name="reference/events")

::Compiled(name="reference/events" part="client")
