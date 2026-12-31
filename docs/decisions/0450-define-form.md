# 0450: `defineForm` checks a form with and without JavaScript

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

`whippet-lang/forms` exports `defineForm(schema, { name, messages, sensitive })`. The schema is a `t.Object` with one
property per field. One call checks every path a submission takes:

```ts
const result = await contact.parse(input, ctx); // Request | FormData | URLSearchParams | Elysia body | live state
if (!result.ok) return fail(result.errors); // live action: errors.key
if (!result.ok) return contact.retry(result, "/contact"); // plain post: back to the page (0452)
```

- `parse` answers `{ ok: true, data, values }` or `{ ok: false, errors, values }`. `data` is `Static<schema>` with a
  `ReceivedFile` for each `upload()` field (0454). Anything that is not a form input counts as an empty form, so
  `parse(body)` takes Elysia's `unknown` body without a cast.
- **Coercion** (forms send strings): numbers for `t.Number`/`t.Integer` (and Elysia's numeric unions), checkboxes
  (`"on"`; absent is `false`, also for `t.Literal(true)`), repeated names for `t.Array`, literals and enums. An empty
  optional field is left out. Values already typed (live state) are kept. A value that cannot be converted stays as
  sent, and the schema refuses it with a message.
- Each field is checked by **its own validator** (Elysia's `getSchemaValidator`), so every field gets a message, not
  only the first failing one. Unknown fields are ignored.
- **Values to show again** are strings. Upload fields, fields in `sensitive` and names matching
  password/passcode/secret/token/card/cvc/pin are never kept.

## Why

The brief asks for validated input and progressive forms. Whippet had two half-answers that disagreed: live `fail()`
messages, and Elysia's `t` body validation, whose 422 JSON a browser without JavaScript shows as raw text. One
definition and one call keep the rules and the messages in one place, with no new template syntax.

## Not chosen

- **A `form` keyword or `@form` section:** new syntax for what a function does.
- **Throwing on invalid input:** forms are expected to be wrong; a result is easier to branch on.
