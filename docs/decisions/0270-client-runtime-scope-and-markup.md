# 0270: The client module, its scope and the markup the runtime reads

**Status:** accepted, 2026-12-30. Refines [0260](0260-client-state-contract.md) on the runtime side, so the client
compiler (0261–0269) and the runtime agree on the exact names. Changes go through the lead.

## The client module

`compile(...).client` is the source of one ES module per component, bundled for the browser (0271):

```js
import { cart } from "../stores/cart"; // only for `store cart` lines (decision 0009)

export default {
  // Optional. Receives the JSON of `data-w-state` and returns the initial state; without it the JSON is used.
  state: (init) => ({ ...init }),
  // Optional. Local name -> the imported store, for every `store name` line.
  stores: { cart },
  // Plain functions, referred to by index from the markup.
  fns: [
    (scope) => scope.state.open, //                      data-w-show, data-w-text, data-w-attr, ...
    (scope, $event) => {
      scope.state.open = false;
    }, // data-w-on
    (scope) => scope.call("remove", [scope.cap("todo.id")]),
  ],
};
```

## The scope

Each `data-w-client` root has its own scope; a function receives it with `el` set to the element it runs for.

| Member                 | Meaning                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `scope.state`          | The root's client state, reactive. Handlers assign to it: `scope.state.count += 1`.                         |
| `scope.stores.name`    | The page's one instance of a store, reactive, by the local name in `stores`. Assign to fields, not to it.   |
| `scope.cap(path)`      | A captured server value by its exact path (`"user.id"`): the nearest `data-w-cap` from `el` up to the root. |
| `scope.pending(name?)` | Whether that action (or, without a name, any action) of the enclosing live component is running. Reactive.  |
| `scope.call(a, args)`  | Queues action `a` of the enclosing live component with arguments evaluated in the browser.                  |
| `scope.el`             | The element.                                                                                                |

`call` and `pending` belong to the nearest `data-whippet` root around the client root. An island that is not inside
a live component has no actions: `pending()` is `false` and `call` logs an error.

## Markup

| Attribute                                               | On                     | Meaning                                                                                                                        |
| ------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `data-w-client="<component id>"`                        | the component's root   | Which module's functions this root uses.                                                                                       |
| `data-w-state='{"open":false}'`                         | the root               | Initial client state (JSON), read once when the root connects.                                                                 |
| `data-w-cap='{"user.id":3}'`                            | the root or an element | Captured values (JSON object keyed by path). Per element for values that differ per `@for` item.                               |
| `data-w-wrap`                                           | a wrapper root         | The compiler's wrapper `div` around several top-level nodes; styled `display: contents`.                                       |
| `data-w-on='[{"event":"click","modifiers":[],"fn":1}]'` | any element            | Handler entries with `fn` instead of `action` + `args`. Both shapes may appear in one list.                                    |
| `data-w-show="0"`                                       | any element            | `hidden` while the function is falsy. The server writes the initial `hidden`.                                                  |
| `data-w-text="0"`                                       | any element            | Text content (`null`/`undefined` write nothing).                                                                               |
| `data-w-attr="href:2 aria-expanded:3"`                  | any element            | Attributes, with the server's rules: `null`/`undefined`/`false` remove, `true` is bare except `aria-*`/`data-*`.               |
| `data-w-class="active:4"`                               | any element            | Toggles one class each.                                                                                                        |
| `data-w-style="height:5"`                               | any element            | One style property each, set through the CSSOM (allowed by a strict `style-src`).                                              |
| `data-w-bind="value:draft"`                             | fields                 | A path whose first name is client state or a store is client-side: two-way, never sent. Any other path is server state (0170). |
| `data-w-modal`                                          | `<dialog>`             | `dialog(modal)`: `showModal()` when inserted (or shown), focus back to the opener when removed or closed.                      |

An element belongs to its nearest `[data-w-client]` or `[data-whippet]` (itself included), so names never leak
between nested components: an island's functions never run for the live component inside it, and the other way
round.

URL attributes set from `data-w-attr` (`href`, `src`, `action`, `formaction`, `srcset`, … the server's own list)
go through the shared `isSafeUrl`; an unsafe value becomes `about:invalid#whippet-unsafe-url`, as on the server.
`on*` names and `style` are refused (`data-w-style` exists for styles).

## Why indexes and one scope object

The functions are ordinary code in a bundled script, so the page needs no `unsafe-eval` and no `unsafe-inline`
script. Indexes keep the markup short and give nothing to inject: an attribute naming a function that does not
exist does nothing.
