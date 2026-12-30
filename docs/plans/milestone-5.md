# Milestone 5 plan: live server state

The brief's milestone 3. **Build:** `@server`, snapshots, actions, bindings, morphing.
**Done when:** the todo example works, and every security requirement has a passing test.

## Scope

1. **Compiler:** `guard`, `state` (with `t` schema or plain type), `load`, `action` with `t`-typed parameters,
   `await`, `fail`, `dispatch`, `redirect`, `errors.key`. The live/server split: server state is assignable only
   in actions. Keys are required in `@for` inside live components. Live components nested in live components
   are an error. `bind:` only on schema-backed state. `pending(action)` and calls to actions from `on:`
   handlers compile to runtime calls; everything else in `@client`, `show` and client-only handlers stays
   milestone 6 (WHIP9001).
2. **Snapshot:** component id, instance id, build id, props, state, identity, issue time, expiry; HMAC-SHA-256
   with the `snapshot` key from decision 0100, constant-time verify. Signed, not encrypted, and the docs say so.
3. **Action endpoint** at `path` (default `/_whippet`): checks in the brief's order: origin, body size,
   signature, expiry, build id, identity, binding paths and schemas, action name (own declared actions only;
   `constructor`, `__proto__` and friends rejected), argument schemas, guard. Then action, loads, render, new
   snapshot; responds with HTML, events and errors. 409 for an old build. Rate-limit hook. Production errors are
   a generic message plus an id.
4. **Browser runtime, first version:** Alpine 3 and `@alpinejs/morph`, hidden behind Whippet's own runtime
   module, served by the plugin from `@whippetHead` only on pages with live components. Requests per component
   are queued; morphing keeps focus, selection, scroll and text typed since the request; 409 reloads; network
   failure shows a dismissible message and never drops input; `redirect()` in an action navigates; `dispatch`
   fires DOM events. The CSP limit (`unsafe-eval`) is documented.
5. **Examples:** `examples/todo`, the smallest live app, with Playwright tests for focus, fast typing,
   overlapping actions and network failure.
6. **Security tests** for every item in the brief's security list, and the threat model page completed.
7. **Docs:** tutorial (ten minutes, ends with a working live todo list), guides for state and loads, forms and
   validation; concept pages for one click from browser to server and back, the snapshot, where code runs.
