# 0322: The browser's own form validation runs before a submit action

**Status:** accepted, 2026-12-30. Milestone 7 (the admin example).

The admin's dialog and settings form use `input(type="email")` and `on:submit.prevent={save()}`. A submit event
only fires once the form passes the browser's constraint validation, so `not-an-email` never reaches the server:
the browser shows its own message on the field, keeps the text and sends nothing. Values the browser accepts but
the server refuses, such as `ada@localhost` (no dot in the domain) or a name of spaces, reach the action, whose
`fail()` errors appear beside each field (`p#email-error`, named by the field's `aria-describedby`), with the typed
text kept.

Whippet does not add `novalidate` to forms with a submit handler. Native validation is the author's choice
(`required`, `type`, `pattern`), works without JavaScript, and is announced by the browser; switching it off
silently would change what the template says. The checklist item "invalid input shows errors beside each field
and keeps what was typed" is tested with both kinds of value: one blocked by the browser (no request, value kept,
`validity.valid` false) and ones refused by the server (each error under its field, values kept, nothing saved).
