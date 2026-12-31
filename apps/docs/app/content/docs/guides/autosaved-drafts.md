---
title: Autosaved drafts
description: "Keep what visitors type in a form across reloads with data-autosave: saved in the browser, restored on the next visit, cleared on a successful submit, never for passwords."
imports:
  Snippet: ../../../components/Snippet.whip
---

A visitor who reloads the page, or closes the tab by mistake, should not lose a long message. Add `data-autosave` with a name to a form: what they type is saved in their browser and put back the next time the form is shown, until they send it.

The todo example's `/helpers/contact` page:

::Snippet(file="examples/todo/app/components/helpers/Contact.whip")

The name and message survive a reload. The password field is never saved.

## How it works

1. Each change is saved 300 ms after the visitor stops typing, to `localStorage` under `whippet:draft:contact`, as one value per field name.
2. When the page loads, the saved values go back into the fields the visitor has not touched yet, and screen readers hear "Your draft was restored." The fields fire `input` and `change`, so live bindings send the values with the next action, as if typed.
3. Submitting the form removes the draft. If the server refuses the submit and a field comes back with `aria-invalid="true"`, the draft is saved again.
4. It works on live forms and on plain forms that post to a page; a page with only a plain form loads the small helper script without the live runtime.

## Options

| Attribute | On | Effect |
| --- | --- | --- |
| `data-autosave="name"` | the form | Saves and restores the form's fields under this name. |
| `data-autosave-storage="session"` | the form | Keeps the draft in `sessionStorage`, which ends with the tab. |
| `data-autosave="off"` | a field | Never saves this field. |
| `data-restored="…"` | the form | The announcement after a restore. Default "Your draft was restored." in the page's language. |

## Security

Drafts are stored as plain text in the visitor's browser, readable by anyone who uses the same device and profile. These fields are never saved: passwords, hidden fields, file inputs, buttons, disabled fields, fields without a `name`, and fields whose `autocomplete` names a password, a one-time code or card details (`cc-number`, `cc-csc` and the other `cc-` values). Mark anything else sensitive with `data-autosave="off"`, or do not autosave forms that hold personal data people may fill in on shared computers. The server sees nothing until the form is submitted.

## Limits

- One draft per name per browser: two tabs with the same form overwrite each other's draft.
- If storage is full or blocked (some private modes), the form works without drafts.
