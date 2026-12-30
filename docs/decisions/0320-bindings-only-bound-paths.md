# 0320: The endpoint accepts only the paths the template binds

**Status:** accepted, 2026-12-30. Changes [0182](0182-action-endpoint.md); found by the admin example (milestone 7).

## Problem

0182 let a binding reach any property its state's object schema declares. The admin example's `form` state is
`t.Nullable(t.Object({ id, name, email, role }))`, and its dialog binds `form.name`, `form.email` and `form.role`.
`form.id` is in the schema because the server sets it (`edit(id)` and `create()`), not because the browser may.
Under 0182 a browser could send `bindings: { "form.id": 12 }` (or the whole `form`) and save another user's
record from a form opened for a different one. The checklist says the id "cannot be changed from the browser".

## Decision

- A live definition gains `bindings: readonly string[]`: every dotted path of server state with a `t` schema that
  a `bind:value` or `bind:checked` in the template writes, sorted (`compiler/live/bound.ts`). The compiler emits it
  next to `state`. `@component` bodies are skipped: they cannot see server state (WHIP3013).
- `applyBindings` refuses, with 400 `Binding "form.id" is not bound in the template.`, any path not in that list,
  before the schema checks of 0182, which stay as they were (a hand-written definition can still be wrong).
- So a binding is exactly what a field on the page can send. A whole object (`form`) is accepted only when the
  template binds the whole object.

The field is required, not optional: an optional field would let a definition without it fall back to the looser
rule, and every compiled module is regenerated anyway. Hand-written definitions in the tests list their paths.

## Tests

`test/live/bindings.test.ts` (paths, nullable objects, unbound paths with values their schema allows),
`test/live/endpoint.test.ts` (whole objects and unbound sub-objects are now 400), the compiled list in
`test/live-compiler/codegen.test.ts`, and in Chromium `examples/admin/test/admin.e2e.ts`: forged `form.id`, a field
rewired to `form.id` in the page, and a snapshot rewritten with another id are all refused and change nobody.
