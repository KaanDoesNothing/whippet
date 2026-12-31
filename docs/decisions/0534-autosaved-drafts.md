# 0534: Autosaved drafts with `data-autosave`

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0530](0530-app-helpers-script.md).

## Decision

`form(data-autosave="contact")` saves the form's fields to `localStorage` under `whippet:draft:contact` 300 ms
after the visitor stops typing, puts them back after a reload, and removes them when the form is submitted.
`data-autosave-storage="session"` uses `sessionStorage` (the draft ends with the tab). It works for live forms and
for plain forms, which get the helpers script without the runtime.

A form attribute was chosen over a store option (0009): drafts belong to one form, need no reactive state, and
must work on forms that have no `@client`.

- **Restoring** writes only fields the visitor has not changed since the page loaded, and fires `input` and
  `change`, so live bindings send the values with the next action and client bindings see them. A polite status
  says "Your draft was restored." (`data-restored` replaces it).
- **Submitting** removes the draft. When the submit is refused and a field comes back with `aria-invalid="true"`
  within ten seconds (the forms helpers write it, 0451), the draft is saved again.
- **Never saved:** `password`, `hidden`, `file` and button inputs, fields whose `autocomplete` names a password, a
  one-time code or card details (`cc-…`), disabled fields, fields without a `name`, and fields marked
  `data-autosave="off"`.
- Storage that throws (private mode, quota, blocked) leaves the form working without drafts.

## Security

Drafts sit unencrypted in the browser of whoever uses the device. The guide says not to autosave forms with
personal data on shared computers and lists what is skipped. The server never sees a draft until it is submitted.

## Limits

- One draft per name per browser; two tabs editing the same form overwrite each other's draft.
- Fields added after the page loaded are saved but restored only on the next load.
