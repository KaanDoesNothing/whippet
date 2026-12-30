# 0261: Compiling client state and browser code

**Status:** accepted, 2026-12-30. Implements the compiler side of [0260](0260-client-state-contract.md), with the
exact names of [0270](0270-client-runtime-scope-and-markup.md); refines [0171](0171-live-compiler.md) and
[0009](0009-shared-stores.md).

## Where code runs

`live/check-markup.ts` walks the markup once, with the template's `@let`, `@for` and `@component` names in scope, and
classifies each piece of embedded code by the free names scope analysis finds on its oxc tree (never by text):

- **Handlers** run in the browser. A handler that is exactly one call of an action whose arguments use only server
  values keeps the milestone 5 entry `{ event, modifiers, action, args }` (the server computes the arguments). Any
  other handler becomes a function of the client module, `{ event, modifiers, fn }`. Both shapes share one
  `data-w-on` list. A milestone 5 live component therefore needs no client module and its output is unchanged.
- **Attributes, `show`, class toggles, style properties and element text** run in the browser when they mention client
  state, a store, or the `pending` built-in; otherwise on the server. `pending(x)` as a whole attribute value keeps
  the milestone 5 `data-w-pending` form.
- **Control flow, `@let`, `@html`, `@markdown`, props, spreads and whole `class`/`style` values** run on the server
  only; client state, a store or `pending()` there is WHIP3015, which suggests `show={...}` (or toggles).

The walk fills a `ClientPlan` (`client/plan.ts`): the client module's functions by index and, per element, its
handlers, browser values, `show`, text, `modal` and captures. `analyzeFile` returns it with the diagnostics, so
`compile()` walks the markup once; `generate()` computes it itself when called alone.

## Browser code

`client/browser.ts` rewrites a piece for the scope of 0270 (`$$s`, a name user code never uses): client state is
`$$s.state.x`, a store `$$s.stores.x`, `save(a)` is `$$s.call("save", [a])` (arguments evaluated in the browser),
`pending(save)` is `$$s.pending("save")` (and `false` in the copy the server evaluates for the first render), and a
server value is `$$s.cap("path")`. `$event`, globals and names the piece declares itself stay as written. A handler
that awaits at its top level becomes an `async` function.

**Captures, exact path only.** From a server name the capture extends through property reads, non-null and `as`
wrappers, parentheses and optional chains, and stops before a method call (the method runs in the browser on the
captured value) and before a computed key that is not itself a literal or a plain server path. So `edit(user.id)`
captures `user.id`, `user.name.trim()` captures `user.name`, `row[column.key]` captures that value, and only
`rows[clientIndex]` captures the array, because the code reads the array. The key is the path as written; the
server evaluates the same text while rendering. Tests check that no capture in the admin example is a whole object.

**Captures go on the element** whose browser code reads them (`data-w-cap`, JSON keyed by path), never on the root,
so each `@for` item carries its own values and a morph updates them. JSON drops `undefined` values; the runtime then
looks further up for the key, which can only find a same-path capture of an outer element.

## Markup and roots

`client/apply.ts` turns the plan into ordinary attributes before code generation, so escaping and the value rules
apply unchanged: `show` becomes `hidden={!(test)}` plus `data-w-show`; browser attributes, toggles and style
properties keep the server's first value plus `data-w-attr`, `data-w-class`, `data-w-style`; text gets `data-w-text`;
`dialog(modal)` becomes `data-w-modal`; bindings to client state or a store write `data-w-bind` like server bindings
(the runtime tells them apart by the first name, per 0270) and the first value.

A component with `@client` or any browser code gets a root: `data-w-client="<component id>"` and, with client state,
`data-w-state` (the server's values of the initial expressions, as JSON). When the markup has exactly one top-level
element (after `@doctype`, `@let` and `@component`), the root attributes go on it (`<html>` in `AdminLayout`);
otherwise a `div data-w-wrap` wraps the markup, inside the live root for a live component. Bare `data-w-wrap` and
`data-w-modal` are written `="true"`, the usual rule for bare `data-*` attributes.

Client state is computed on the server once per render (`const open = (false);`, with the written type), after
props and `@route` data, and after the state and loads of a live component, so `show` and text render correctly and
nothing flashes. A live action re-renders with the initial values; the runtime keeps the browser's own.

## The client module

`compile()` returns it as `result.client` (TypeScript, like the server module) when the component has a root:

```ts
import { cart } from "../stores/cart"; // only the bindings `store` lines name, from the .whip file's specifier
const $t = (value: unknown): string => (value === null || value === undefined ? "" : String(value)); // with text
export default { stores: { cart }, fns: [($$s) => ($$s.state.open), ($$s, $event) => { ... }] };
```

`state` is left out: the runtime uses the JSON of `data-w-state` (0270). Text functions return the element's whole
text, with values written as the server writes them.

## Scope rules

- Client state is not in scope inside `@component` (it is hoisted out of the component): WHIP3013. Actions cannot be
  called or watched there either. Handlers and `show` otherwise work in local components; their captures are theirs.
- Islands (components without `@server`) may hold handlers, bindings to client state and live components; nested
  components have their own roots, so names never leak (tested by rendering an island inside an island).
- Event handlers and bindings on a component call are WHIP2004, like class toggles there.

## Deviation to raise

Decision 0009 says expressions that depend on a store _should_ use `show` rather than `@if`. Since a store changes in
the browser after the server rendered, the compiler treats a store in server-only code like client state (WHIP3015),
which is the brief's rule for client state. If stores in `@if` should stay legal (rendering with the initial value),
this is one condition in `clientInServer`.

## Benchmark

`Users.whip` and `AdminLayout.whip` used to stop after analysis with WHIP9001; they now generate a server and a
client module, so their compile entries in `bench/baseline.json` were re-recorded (0.614 ms and 2.809 ms, from 0.352
and 1.911 ms). The other entries are unchanged and within the check's tolerance.
