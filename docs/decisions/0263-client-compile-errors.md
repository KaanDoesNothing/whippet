# 0263: Compile errors of client code

**Status:** accepted, 2026-12-30. The brief's rule 4 and the plan's milestone 6 errors, with [0261](0261-client-compiler.md).

| Code     | When                                                                                                                                                                                                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WHIP3009 | assigning server state, a load, a prop, a template value or an import in browser code; assigning a store itself; changing client state in an expression that computes a value                                                                                                           |
| WHIP3010 | calling an imported function in any browser code (stores are data, so `cart.items.push(x)` is fine)                                                                                                                                                                                     |
| WHIP3011 | `bind:` on anything but client state, a store, or schema-backed server state                                                                                                                                                                                                            |
| WHIP3013 | client state or a store in `@server`; client state inside `@component`; `$event` outside a handler; an action not called, or called outside a handler or inside `@component`; `t`, `fail`, `dispatch`, `redirect` in browser code; calling a server value the browser gets only as JSON |
| WHIP3015 | **new:** client state, a store or `pending()` in control flow, `@let`, `@html`, `@markdown`, props, spreads, whole `class`/`style` values. Suggests `show={...}` or toggles.                                                                                                            |
| WHIP3016 | **new:** text that uses client state is not the only content of its element, or contains literal HTML (the browser sets `textContent`)                                                                                                                                                  |
| WHIP5005 | **new** (`whippet check`): a `store` line names an import that is not a `store(...)`                                                                                                                                                                                                    |
| WHIP2008 | a `store` line naming something that is not an imported value, or twice; client state repeating a prop name in an island                                                                                                                                                                |
| WHIP2004 | handlers and bindings on component calls; `show` without an expression; `modal` with a value                                                                                                                                                                                            |
| WHIP3001 | `show` together with `hidden`                                                                                                                                                                                                                                                           |

**WHIP9001** is no longer reported by anything: every client feature it marked is built. The code stays reserved
(codes are never reused) and its docs page says no feature reports it now.

Each new code has a page in `apps/docs/lib/errors.ts` with a failing and a fixed sample in
`apps/docs/src/samples/errors/`.
