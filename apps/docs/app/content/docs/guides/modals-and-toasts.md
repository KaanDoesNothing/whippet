---
title: Modals and toasts
description: "Modal dialogs opened by client state or by the server, focus handling, and toasts sent from actions with dispatch()."
imports:
  Callout: ../../../components/Callout.whip
  Sample: ../../../components/Sample.whip
---

A modal dialog asks for something without leaving the page, and a toast says what an action did. When nothing needs the server, such as "Are you sure?", keep the dialog in client state:

::Sample(name="reference/dialog")

## How it works

### A dialog in the browser

`dialog(modal ...)` opens with the browser's `showModal()`: focus moves inside, the rest of the page is inert, Escape closes it, and focus returns to the button that opened it. `on:close` puts the state back after Escape.

### A dialog the server opens

When the dialog edits data, let the server open and close it:

::Sample(name="guides/EditName")

- `draft` is `null` while the dialog is closed. `edit()` fills it, so `@if` inserts the dialog, and it opens as a modal on insertion.
- `on:cancel.prevent={close()}` turns Escape into an action, so the server's state stays the truth.
- When `save()` fails, the dialog stays open with the message. When it succeeds, `draft` is `null` again, the dialog is removed, and focus returns to "Change name".
- `autofocus` puts the cursor in the field when the dialog opens.

### Toasts

`toasts: true` in the config gives every page a ready-made, accessible toast region for these events; see [Toasts and confirm](/guides/toasts-and-confirm). To build your own instead:

An action announces its result with `dispatch(event, detail)`. The browser fires it as a DOM event on the component after the update, and it bubbles. One small island catches it anywhere on the page:

::Sample(name="guides/Toaster")

- `on:toast.window` listens on the window, so the toaster can sit in the layout, far from the component that dispatched.
- `role="status"` makes screen readers announce the message without moving focus.
- `show` keeps the element in the page, so the announcement region exists before the first toast.

::Callout(title="Put the toaster in the layout" tone="tip")
  The admin example's layout holds its toast in the same way, as client state on `body`. Every page then gets toasts without asking for them.

## Options

| Syntax | What it does |
| --- | --- |
| `dialog(modal)` | Opens with `showModal()` when inserted or shown |
| `on:close={...}` | Runs when the dialog closes, Escape included |
| `on:cancel.prevent={...}` | Keeps the dialog open on Escape and runs your code instead |
| `dispatch(event, detail)` | In an action: fires a DOM event on the component after the update |
| `on:event.window={...}` | Listens on the window, for events from anywhere on the page |
| `toasts: true` | The ready-made toast region, in the config |

## Limits

- Escape closes a dialog in the browser without knowing which state opened it; `on:close` or `on:cancel.prevent` puts the state right.
