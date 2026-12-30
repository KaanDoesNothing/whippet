# 0321: A bound select or textarea shows its server value; bindings walk into nullable objects

**Status:** accepted, 2026-12-30. Changes [0171](0171-live-compiler.md) and [0182](0182-action-endpoint.md); found
by the admin example (milestone 7).

## Problems

1. 0171 left the value of a `select` or `textarea` bound to server state to the runtime ("a `select` shows its
   first option until the runtime loads"), but the runtime never set it. After every morph it resets a bound field
   to what the server rendered (`defaultSelected`), so the Users page's role filter jumped back to "All roles"
   after each search, and the edit dialog showed "Staff" for an admin: saving the dialog without touching the role
   would have demoted them. Without JavaScript the wrong option showed from the start.
2. A binding into `t.Nullable(t.Object(...))`, the admin's `form`, was refused as "not schema-backed state":
   `propertySchema` only walked into a plain object schema, so the edit dialog could not save at all.

## Decision

- The compiler adds `selected={$w.selected(bound, value)}` to each `option` of a `select` bound to server state
  (`compiler/live/field-value.ts`), inside `optgroup`, `@if`, `@for` and `@match` too. The value is the option's
  `value` attribute, or its text with white space collapsed and trimmed, as the browser reads it. An option that
  sets `selected` itself, or whose value cannot be known (a spread, content other than text), is left alone.
  The bound path is read with optional chaining (`form?.role`), so a select that renders while its object is
  `null` selects nothing instead of throwing.
- `$w.selected` (`server/select.ts`) compares as text, and for an array (a multiple select) checks membership;
  `null` and `undefined` select nothing.
- A `textarea` bound to server state with no content of its own renders the escaped value as its text.
- Bindings to client state are untouched: the client runtime applies those after every morph (0272).
- `propertySchema` walks into the single object member of a union whose other members are only `null` or
  `undefined` (`t.Nullable`, `t.Optional`). While the value is `null`, a path into it is still a 422 (0182).

## Tests

`test/live-compiler/codegen.test.ts`, `test/server/select.test.ts`, `test/live/bindings.test.ts`, and in Chromium the
admin's role filter kept across a slow search and the dialog showing an admin's current role.
