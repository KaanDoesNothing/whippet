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
- `$event` is the DOM event.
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
| a key name | For keyboard events: `KeyboardEvent.key` in kebab case (`enter`, `escape`, `arrow-down`, `page-up`, `a`), plus `space` and `esc`. System keys `ctrl`, `shift`, `alt` and `meta` combine with them: `on:keydown.ctrl.enter`. All must match. |

A plain `onclick="..."` attribute with a dynamic value is [WHIP4001](/errors/whip4001). Use `on:click`.

## bind:

::Sample(name="reference/bind")

`bind:value` (inputs, text areas, selects) and `bind:checked` (checkboxes) keep a field and a state in step.

- On **client state**, every input updates the state at once.
- On **server state**, the state needs a `t` schema ([WHIP3011](/errors/whip3011)). The value is sent with the next action, not on every key press, and the server checks it against the schema. A value that does not match answers 422.
- Fields of an object state can be bound, as in `bind:value={form.name}`, when the schema describes them.

## pending

`pending(add)` is true in the browser while the action `add` runs, and `pending()` while any action of the component runs. The server renders both as `false`. Use them to disable a button or to set `aria-busy`. In the [@server sample](/reference/server), `button(type="submit" disabled={pending(add)})` compiled to `disabled` set from `false`, plus `data-w-pending="disabled:add"`, which the runtime reads.

## Compiled result

The handlers above became functions of the component's browser module. The modifiers stay data in `data-w-on`, which the runtime reads:

::Compiled(name="reference/events")

::Compiled(name="reference/events" part="client")
