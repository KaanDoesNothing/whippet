# 0451: Field messages and translations

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

- The message comes from the **kind of problem**, worked out from the field's schema and value: `required`,
  `minLength`, `maxLength`, `format`, `pattern`, `number`, `integer`, `minimum`, `maximum`, `choice`, `minItems`,
  `maxItems`, `fileSize`, `fileType`, `invalid`. Never from TypeBox's message, which is written for developers and
  quotes the value ([0211](0211-define-route-and-validation.md) drops it for the same reason).
- Plain English defaults: "Use at most 100 characters.", "Choose a file smaller than 2 MB.".
- `messages` per field: one message for every kind, or one per kind; `"*"` for every field. A message is a string or
  a function of `{ field, kind, limit?, detail? }`. Functions run when the form is checked, which happens inside the
  request's locale (server routes and live actions run in `inLocale`), so `translate()` of `whippet-lang/i18n`
  answers in the visitor's language. The forms module does not import i18n.
- One message per field: the first rule it breaks.
