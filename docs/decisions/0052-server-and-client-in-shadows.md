# 0052: `@server` and `@client` in shadow TypeScript

**Status:** accepted, 2026-12-30. `fail`, `errors`, `pending`, bindings and nested live components are typed more precisely since [0171](0171-live-compiler.md).

Live components are milestone 3 and client state milestone 4, but the admin example already uses both, and its
markup refers to states, loads, actions, `errors` and `pending`. Skipping the sections would report every such name
as unknown.

**Decision:** type what the brief already settles, loosely where it does not.

- Built-ins come from `const { ctx, t, fail, dispatch, redirect, errors, pending } = $$server()`: `ctx` is the
  `Context` interface applications augment, `t` is Elysia's `t`, `fail()` and `redirect()` return `never`, `errors`
  is `Partial<Record<string, string>>`, and `pending(action?)` returns `boolean`.
- `state name: t.X(...) = init` becomes `const $$schemaN = t.X(...)` and
  `let name = $$state<Static<typeof $$schemaN>>(init)`. A TypeScript type is passed the same way; an inferred state
  is `let name = $$state(init)`, which widens literals as `let` does. `$$state` instead of `let name: T = init`
  keeps TypeScript from narrowing `form: Form | null = null` to `null` for the whole template, since actions change
  state.
- `load name = expr` is `const name = await (expr)`; `guard expr` is `await (expr)`.
- `action name(p: t.X())` is an async function whose parameters have the schema's static type; the body is checked as
  written.
- Event handlers are closures with `$event: CustomEvent<any>`; bindings are read as expressions.

**Not modeled yet:** where code runs, capture rules, client state in server code, and assigning server state in a
handler. Those compile errors belong to analysis in milestones 3 and 4, not to the type checker.

The admin example's nine views produce no type errors under these rules. They only report WHIP9001 for features that
are not built yet.
