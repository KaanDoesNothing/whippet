# 0671: Events and bindings on component calls

**Status:** accepted, 2026-12-31. Builds item 1 and 2 of [0669](0669-shadcn-port-gaps.md); uses rest props (0652).

## Syntax

```whip
// Rating.whip: a component declares the events it sends, with the type of their detail, among its props.
@props
  value: number = 0
  on:valuechange: number
  ...attrs

@client

div(role="group" {...attrs})
  button(on:click={value = 4; dispatch("valuechange", 4)}) 4
```

```whip
// A caller listens on the call, or binds a prop.
Rating(on:valuechange={last = $event.detail})
Rating(bind:value={stars})
Dialog(bind:open={open})
Button(on:click={save()})
Input(bind:value={email})
```

- **`on:name: Type` in `@props`** declares an event the component sends; `Type` is `$event.detail`'s type. It reuses
  the `on:` family (conventions: no new section). It is not a prop: it has no default and is not destructured. The
  parser tells it from a prop called `on` by the missing space: `on:change: string` is an event, `on: boolean` a prop.
- **`dispatch(name, detail)`** in a handler of a client component sends a bubbling `CustomEvent` from the
  component's root. Live components already had `dispatch` in actions (it fires on the live root); it is now also
  allowed in their browser handlers. A declared event needs a detail of its type (`whippet check`); any other name
  takes any detail.
- **`on:name={...}` on a call** passes the handler to the callee in its rest prop. The callee's `{...attrs}` puts it on
  an element, where events from inside bubble to it, so undeclared DOM events work too (`Button(on:click=...)`).
  `$event` is `CustomEvent<Type>` for a declared event and the DOM's event type otherwise. A callee without a rest
  prop that does not declare the event refuses it (WHIP5002 at the attribute).
- **`bind:prop={x}` on a call** passes `prop={x}` and updates `x` from the callee's `propchange` event. For `value` and
  `checked` it also binds the native field the rest prop lands on, so `Input(bind:value={email})` works without
  browser code in Input. `x` is client state, a store, or server state with a schema (live components), as for
  elements; `whippet check` checks the prop's type and that the detail fits `x`.
- **Bindable props.** In a client component (`@client`, no `@server`), a prop `p` with a declared `on:pchange` event
  is client state in browser code: it starts from the caller's value and handlers may change it. When a caller binds
  it, the runtime keeps the two in step both ways: the callee's event writes the caller's state, and a change of the
  caller's state is written to the callee's state of the same name. After a live update, client state whose server
  value changed takes the new value, so a live caller's `open` reaches the dialog too.

## How it works

- The analysis plans a call's `on:` and `bind:` on a stand-in element, so they get the same checks and the same
  `data-w-on` entries as on an element. A binding adds `{ event: "propchange", bind: "x" }`, which the runtime writes
  to the state path (client) or sends with the next action (live).
- The entries travel as `$w.forward(entries, $$d)` in the `data-w-on` prop. When a spread places them, `$w.attrs`
  joins them with the element's own `data-w-on` (and `data-w-bind` and `data-w-cap`), and adds `up`: the number of
  browser roots between the element and the caller, so a forwarded handler runs in the caller's module even on an
  element inside a callee that is a client component (decision 0672 counts the roots).
- A modal dialog driven by `show` is no longer given `hidden`: a closed dialog is hidden by the browser, and `hidden`
  kept one opened by an invoker command (`command="show-modal"`) invisible until the state caught up.

## Tooling

`whippet check` types `$event`, the bound prop and `dispatch`; the declaration for TypeScript importers lists each event
as an optional `"on:name"` handler; the formatter keeps event lines in place; the VS Code grammar colours them and
completion offers declared events on a call.

## Limits

- Events fire on the callee's root; the rest prop must land on that root or an element around where the event is
  sent (a wrapper whose child component sends it).
- A field binding forwarded with `bind:value` reaches a native field of a component without browser code; a client
  component binds through its `valuechange` event instead.
- A live component cannot take handlers through its props (its props are kept in its snapshot).
