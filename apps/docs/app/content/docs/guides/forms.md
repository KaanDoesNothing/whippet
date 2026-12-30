---
title: Forms and validation
description: "Live forms with bound fields, schemas for shape, fail() for messages, accessible errors, and plain forms that work without JavaScript."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

::Sample(name="guides/SignUp")

A live form binds its fields to one state object, submits with an action, and shows a message next to each field that needs one.

## Two kinds of checks

- **The schema** checks shape and size: `t.String({ maxLength: 254 })`. The browser cannot send anything else. A value that does not match is refused with 422 before your action runs. It protects the server; it does not talk to the visitor.
- **The action** checks what a person can get wrong: an empty name, a malformed email, an address already taken. `fail({ field: "message" })` stops the action, keeps the state, and the template shows `errors.field`.

The first message per key wins, and `errors` is empty again after the next action.

## Accessible errors

- Every field has a `label`.
- The message is in an element with an id, and the field points at it with `aria-describedby`. An empty message renders as an empty element, so the id always exists.
- `aria-invalid` marks a field with a message.
- `novalidate` turns off the browser's own bubbles, so every message comes from one place and reads the same.
- `pending(submit)` disables the button while the request is on its way, so a double click does not submit twice.

## While the visitor types

Bound values are sent with the next action, not on every key press. To check a field as the visitor leaves it, call an action on `blur`, as in `on:blur={checkEmail()}`. To check as they type, use a debounce: `on:input.debounce.400ms={checkEmail()}`.

## Without JavaScript

A live form needs the browser runtime. A form that must work without JavaScript, such as sign-in, is a plain `form(method="post")` handled by a route in `app/server.ts` that redirects after the post. The `app` template of create-whippet does this:

::Snippet(file="create-whippet/templates/app/app/pages/signup.whip")

::Callout(title="Never trust the browser" tone="warning")
  Bound state and action arguments come from the browser. Check permissions in the action, against current data, even when the button was hidden: a snapshot can be replayed until it expires.
