# 0170: Contract between the live-component compiler, server and browser runtime

**Status:** accepted, 2026-12-30. Written by the lead so three agents can build milestone 5 in parallel. Each
agent may refine details in its own record (0171–0179 compiler, 0180–0189 server, 0190–0199 browser runtime),
but changes to this contract must be agreed through the lead.

## Compiled module (compiler → server)

A component with `@server` compiles to the usual component (decision 0003) plus a `live` field, typed by
`LiveDefinition` in `packages/whippet/src/live/types.ts` (owned by the server agent, created first):

```ts
interface LiveDefinition {
  /** State names with their `t` schema, or null for plain-typed state that only the server may change. */
  readonly state: Readonly<Record<string, TSchema | null>>;
  /** Initial state from props and ctx, run once on first render. */
  init(env: LiveEnv): Promise<Record<string, unknown>>;
  /** Every `guard` line in order. Throws (redirect, Forbidden, any error) to stop. */
  guard(env: LiveEnv): Promise<void>;
  /** Every `load` line in order, after the action, before each render. */
  load(env: LiveEnv): Promise<Record<string, unknown>>;
  /** Declared actions only, in a null-prototype record. Params are `t` schemas, checked by the server. */
  readonly actions: Readonly<
    Record<string, { readonly params: readonly TSchema[]; run(env: LiveEnv, args: unknown[]): Promise<unknown> }>
  >;
  /** Renders the component body with the current state, loads and errors. */
  render(env: LiveEnv): Promise<string>;
}
```

`LiveEnv` carries `props`, `state` (mutable record; actions assign through it), `loads`, `errors`, `ctx`
(`ResolvedContext`), and the helpers `fail`, `dispatch`, `redirect`. `fail(errors)` returns a branded value
that `run` returns. The server, not the compiled code, decides what runs when.

## Markup (compiler → browser runtime)

The server wraps a live component's HTML in one root element:
`<div data-whippet="<signed snapshot>" data-whippet-component="<id>">…</div>` (display: contents).
Inside it, the compiler writes Alpine-free, runtime-neutral attributes, which the runtime binds:

| Template                             | Output attribute                                        |
| ------------------------------------ | ------------------------------------------------------- |
| `on:click={add()}`                   | `data-w-on="click:add:[]"` JSON-encoded, see below      |
| `on:input.debounce.300ms={filter()}` | modifiers kept in the event key: `input.debounce.300ms` |
| `bind:value={q}`                     | `data-w-bind="value:q"` (dotted paths allowed)          |
| `disabled={pending(save)}`           | `data-w-pending="disabled:save"` plus the server value  |

`data-w-on` holds JSON: `[{"event":"click","modifiers":[],"action":"add","args":[…]}]`, where `args` are the
values the server captured while rendering (exact paths only, never whole objects). Handlers that do more than
call one action are milestone 6 and stay WHIP9001 until then. Milestone 9 replaces the runtime, not this markup.

## Request and response (browser runtime ↔ server)

`POST {path}` (default `/_whippet`), `content-type: application/json`, same-origin:

```json
{ "snapshot": "…", "bindings": { "q": "ada", "form.name": "x" }, "action": "filter", "args": [] }
```

Snapshot: `base64url(JSON{c,i,b,p,s,u,t,x}) + "." + base64url(HMAC-SHA-256)` with the `snapshot` key (0100):
component id, instance id, build id, props, state, identity, issued at, expires at (default 2 hours).

The server checks, in the brief's order: origin, body size, signature, expiry, build id, identity, binding paths
and schemas, action name, argument schemas, guard. Then it runs the action, the loads, renders, and signs a new
snapshot. Responses:

- `200 {"html": "<inner html>", "snapshot": "…", "events": [{"name","detail"}], "errors": {…}}`
- `200 {"redirect": "/login"}` when the action or guard redirected
- `409 {"reload": true}` for another build id; `400`, `403`, `413`, `422` with `{"error": "…"}` otherwise; in
  production a generic message plus an error id.
