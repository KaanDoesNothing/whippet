# 0171: Compiling live components

**Status:** accepted, 2026-12-30. Implements the compiler side of [0170](0170-live-protocol-contract.md); revisits
[0023](0023-lexical-checks-before-type-analysis.md) and [0052](0052-server-and-client-in-shadows.md).

Bound selects and textareas: amended by [0321](0321-server-values-of-select-and-textarea.md).

## Scope analysis on the real syntax tree

`compiler/ts.ts` (still the only module that imports `oxc-parser`) now also returns the syntax tree of a piece of
embedded code (`parseCode`) and the names an import binds (`importNames`). `compiler/live/scope.ts` walks that tree
with real scopes: `var` hoisting, block-scoped `let`/`const`/`class`/functions, parameters, `catch`, loop heads,
`switch` blocks, named function and class expressions; types are skipped. It returns every free name with how it is
used (read, assigned, mutated as `name.x = …`, called, written as `{ name }` shorthand). Every rule below classifies
those free names with the file's table of props, imports, states, loads, actions, client state and built-ins, after
the template's own `@let`, `@for` and `@component` names. Nothing decides where code runs by text matching. The
`pending()` check moved onto the tree too, so `findCalls` in `codegen/scan.ts` is no longer used by analysis.

## Compiled shape

A component with `@server` imports `t` from Elysia as `$t` (only live components import Elysia) and gets a
module-level `$live` built by a factory taking `t`, so a user import named `t` cannot clash:

```ts
const $live: $w.LiveDefinition = ((t: typeof $t): $w.LiveDefinition => ({
  state: { status: (t.UnionEnum([...])), page: null },        // null: plain or inferred type, server-only
  async init($env) { /* built-ins, props */ const status = await ("all"); const page = await (1); return { status, page }; },
  async guard($env) { /* built-ins, props */ await (requireUser(ctx)); },
  async load($env) { /* built-ins, props */ const { status, page } = $env.state; const orders = await (listOrders({ status, page })); return { orders }; },
  actions: Object.assign(Object.create(null), {
    goTo: { params: [(t.Integer({ minimum: 1 }))], async run($env, $args) { const $s = $env.state; const [target] = $args; $s.page = target } },
  }),
  async render($env) { /* built-ins + errors, props, state, loads */ let $o = ""; …; return $o; },
}))($t);
export default $w.component<$Props>({ name, id, styles, live: $live, async render() { throw … } });
```

- Every part starts with `const { ctx, fail, dispatch, redirect } = $env` and the props with their defaults from
  `$env.props`. `render` adds `errors`, the state and the loads, and a `$ctx` whose `context` is `$env.ctx`, so nested
  components get the request context.
- **Action bodies** are the author's statements. Each free reference to a server state, found by scope analysis,
  becomes `$s.name` (`{ name }` shorthand becomes `{ name: $s.name }`), so reads see the current state and writes
  reach the snapshot. Parameters and locals that hide a state keep their own meaning. Lines inside a template literal
  are copied without re-indenting, because their spaces are text.
- The definition's own `render` is a stub that throws: the server renders through `live` (0180).

## Markup

- `on:event.mods={action(args)}` → `data-w-on` with `$w.json([{ event, modifiers, action, args: [(arg), …] }])`.
  The handler is only accepted when it is one call of a declared action. **Capture:** each argument is evaluated on
  the server while rendering and only its value is sent, so `edit(user.id)` sends the number, never `user`. In
  milestone 5 an argument can only use server values (no `$event`, no client state), so this is the same value the
  browser would compute from the captured exact paths; milestone 6 keeps the markup and adds browser-side
  expressions.
- `bind:value={path}` / `bind:checked={path}` → `data-w-bind="value:form.name"` (several separated by spaces), plus
  the server value as the `value` or `checked` attribute. `select` and `textarea` get no `value` attribute; the runtime
  sets their value. (Gap: until the runtime loads, a `select` shows its first option.)
- An attribute whose whole value is `pending(action)` or `pending()` → `data-w-pending="disabled:save aria-busy:"`
  (an empty action means any action) and the attribute rendered with the value `false`, so the normal value rules
  apply (`disabled` is left out, `aria-busy="false"`). The runtime applies the same rules when it changes.
- **Keys:** each element directly inside a keyed `@for` of a live file gets `data-w-key="<key>"`, so the runtime can
  match items when it morphs. This is not in 0170's table; the browser runtime may use it.

## Compile errors (new codes)

| Code     | When                                                                                                                                                                                                              |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WHIP3008 | `@for` without `key` anywhere in a live file, `@component` bodies included                                                                                                                                        |
| WHIP3009 | assigning or mutating server state, a load, a prop or a template value in a handler, in the markup, a guard, a state initialiser or a load                                                                        |
| WHIP3010 | calling an imported function in a handler                                                                                                                                                                         |
| WHIP3011 | `bind:` on anything other than server state with a `t` schema                                                                                                                                                     |
| WHIP3012 | a handler or `pending(name)` naming an action the component does not declare (with a "Did you mean")                                                                                                              |
| WHIP3013 | a name used where it has no value: state or loads in `guard`, loads in state initialisers and actions, client state in `@server`, `pending()` outside a live component, `@children`/`@render` in a live component |
| WHIP3014 | `@server` in a page with `@route`: an action re-renders without the request's route data                                                                                                                          |
| WHIP5004 | (`whippet check`) a live component renders an imported live component                                                                                                                                             |

Also WHIP2008 for a parameter without a `t.` schema, a name declared twice across props, states, loads and actions,
a name that is a built-in of `@server`, and actions named like `Object.prototype` members or `prototype` (the
endpoint refuses them, 0182). `bind:` with another property than `value`/`checked`, or a target that is not a plain
dotted path, is WHIP2004.

**Order of the parts** follows 0180: guard → init → load → render on the first render, so the guard sees only props
and `ctx`, never state; this is why state in a guard is WHIP3013.

**Still WHIP9001 (milestone 6):** `@client`, `show`, `dialog(modal)`, handlers that do more than call one action
(several statements, assignments to client state, calls of globals or template functions), `$event`, handlers and
bindings on components or inside `@component`, handlers and bindings in components without `@server`, and
`pending()` combined with other code. The messages now say "milestone 6", the plan's numbering.

## Nested live components

Where a file alone can prove it, it cannot: components are imports. `whippet check` proves it with types: the
shadow (and the `.d.whip.ts` declaration) of a live component exports `Component<Props> & { readonly live: object }`,
and every component call in a live file passes through `$$notLive(Name)`, whose parameter is `never` for such a type.
The error maps to the component name as WHIP5004. The server also refuses it at render time (0180).

## Shadow typing (replaces part of 0052)

- `fail()` returns a branded `$$Failure` (it no longer returns `never`), as an action returns it.
- `errors` is `Readonly<Partial<Record<K, string>>>` where `K` is the union of the literal keys of every
  `fail({ … })` in `@server`; when a `fail` call passes anything else (`fail(problems)`) or `fail` is passed around,
  `K` is `string`; without any `fail`, `K` is `never`. A misspelled `errors.key` is a type error.
- `pending` accepts only this component's actions (`typeof save | typeof close`).
- In live files, `bind:value` must be `string | number | null | undefined` and `bind:checked` a boolean.

The admin example type-checks with no errors except the milestone 6 WHIP9001s of `Users.whip` and
`AdminLayout.whip`; `Dashboard`, `Orders` and `Settings` compile fully.
