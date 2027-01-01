---
title: Forms and validation
description: "One defineForm schema checks a form with and without JavaScript: field messages, kept values, accessible errors and translated messages."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

A form is defined once, with `defineForm` and a `t` schema, and checked by that one definition everywhere it arrives: as a plain post when JavaScript is off, and as a live action when it is on. Both refuse the same values with the same message beside each field, and both keep what the visitor typed.

::Snippet(file="examples/site/app/forms.ts")

## How it works

The contact form of the example site is a live component whose `form` also has `method` and `action`. With JavaScript, `on:submit.prevent` runs the `send()` action. Without it, the browser posts the same fields to `/api/contact`.

::Snippet(file="examples/site/app/components/ContactForm.whip")

The server route that takes the plain post parses the body with the same form. A refused post answers `303 See Other` back to the form with `contact.retry(result, "/contact")`; an accepted one redirects, so reloading never sends it twice.

::Snippet(file="examples/site/app/api/contact.ts")

The page reads the refused values and messages once, in its `@route`, with `contact.submitted()`, and hands them to the component as props:

::Snippet(file="examples/site/app/pages/contact.whip")

`form.parse(input, ctx?)` takes a `Request`, `FormData`, `URLSearchParams`, Elysia's parsed `body` or live state, and answers `{ ok: true, data, values }` or `{ ok: false, errors, values }`:

- **Strings become what the schema asks for.** `"42"` becomes `42` for `t.Integer()`, a ticked checkbox (`"on"`) becomes `true` and an unticked one (absent) `false`, repeated names fill a `t.Array`, and an empty optional field is left out, so `t.Optional(t.String({ format: "email" }))` accepts an empty box. Live state is taken as it is.
- **`errors`** holds one message per field: the first rule it breaks. `fail(result.errors)` in an action shows them as `errors.key`.
- **`values`** holds what was sent, as strings, to show again. Fields named like a password, secret, token or card number, the fields in `sensitive`, and files are never kept.

## Accessible errors

- Every field has a `label`.
- The message is in an element with an id, and the field points at it with `aria-describedby`. An empty message renders as an empty element, so the id always exists.
- `aria-invalid="true"` marks a field with a message, and nothing marks the others.
- `novalidate` turns off the browser's own bubbles, so every message comes from one place and reads the same.
- `pending(send)` disables the button while the request is on its way, so a double click does not submit twice.

## Options

| Option      | Type                                     | Default  | Example                                |
| ----------- | ---------------------------------------- | -------- | -------------------------------------- |
| `name`      | `string`                                 | `"form"` | `"contact"`: tells two forms apart     |
| `messages`  | per field: a message, or one per kind    | English  | `{ email: "Enter your email." }`       |
| `sensitive` | `string[]`                               | `[]`     | `["iban"]`: never sent back to the page |

A message is a string or a function of the issue, `{ field, kind, limit?, detail? }`. The kinds are `required`, `minLength`, `maxLength`, `format`, `pattern`, `number`, `integer`, `minimum`, `maximum`, `choice`, `minItems`, `maxItems`, `fileSize`, `fileType` and `invalid`. The `"*"` entry sets kinds for every field. A function is called when the form is checked, so `translate()` of `whippet-lang/i18n` in it answers in the visitor's language, as in the example's `forms.ts`.

A form that only ever runs live can also skip `defineForm` and write its checks in the action, with `fail()`:

::Sample(name="guides/SignUp")

Checks only your code can make, such as "this email already has an account", go after `parse`: `fail({ email: "..." })` in a live action, or `contact.retry(result, "/contact", { email: "..." })` for a plain post.

## Security

- **Cross-site posts are refused.** The plugin's cross-site check (`Origin` and `Sec-Fetch-Site`) answers `403` to a form posted from another site, before any route runs, so a form needs no CSRF token. Whippet's tests post from another origin to prove it.
- **Size first.** A form post whose `Content-Length` is over `uploads.maxRequestSize` (default `"16mb"`) is answered `413` before its body is read.
- **The values cookie is sealed.** After a refused post, the values and messages travel in an AES-GCM encrypted, `HttpOnly`, `SameSite=Lax` cookie that lives 60 seconds, is limited to the form's path, and is removed by the page that reads it.

::Callout(title="Never trust the browser" tone="warning")
  Bound state and action arguments come from the browser. Check permissions in the action, against current data, even when the button was hidden: a snapshot can be replayed until it expires.

## Limits

- Fields are flat: one schema property per field name. Nested objects are not read from form posts.
- The values cookie keeps about 3 KB; longer values (a long message) are dropped first, and the messages always stay.
- `form.submitted()` works in a page's `@route` and in the first render of the components on it; in a live action it is empty.
- A form page may be [prerendered](/guides/prerendering): after a refused post, `whippet start` and Vercel render the page instead of serving its file, so the messages show. A static host cannot, and has no server routes to post to.
- In production the values cookie is `Secure`. Safari's engine keeps it but never sends it over plain `http://`, even to `127.0.0.1`, so trying `whippet start` locally in Safari shows no messages after a refused post; over HTTPS, as deployed, it works.
