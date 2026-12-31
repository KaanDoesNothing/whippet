# 0557: Forms validate with the model's schema

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0550](0550-data-layer.md); builds on
[0450](0450-define-form.md).

## Decision

- `model.schema` is `t.Object(columns)` of the declared columns, and `model.pick("name", "bio")` is a `t.Object` of
  some of them, typed. Both go straight into `defineForm(...)` or a route's `body`:
  `const profile = defineForm(users.pick("name", "bio"))`. The parsed data fits `db.users.update(id, data)`.
- The meaning of the wrappers lines up: `t.Optional` is "may be left out" for a form field and for an insert;
  `t.Nullable` is "may be empty" for both. Limits (`maxLength`, `format`, `minimum`) validate the form and are the
  model's documentation; they are not repeated as SQL constraints, except choices, which become a `CHECK`.
- `pick` and not a TypeBox `t.Pick(model.schema, ...)` because it keeps Whippet's own `t.Object` shape that forms
  read field by field, gives a clear error for an unknown column, and keeps the call short.
- The model does not validate on insert: the query layer trusts typed code, and validation happens where input
  arrives (forms, route schemas). Recorded so it is a choice, not an oversight.
