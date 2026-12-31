---
title: Toasts and confirm
description: "toasts: true for an accessible toast region, toast() and dispatch('toast') to show messages, and confirm() for a real dialog instead of window.confirm."
imports:
  Snippet: ../../../components/Snippet.whip
---

`toasts: true` gives every page an accessible toast region. An action shows a message with `dispatch("toast", { message, tone })`, and browser code with `toast("Saved")`. `confirm(message)` asks a question in a real modal dialog and returns a promise of the answer, so a handler can wait for it.

::Snippet(file="examples/helpers/app/components/Notes.whip")

The config turns the region on:

::Snippet(file="examples/helpers/whippet.config.ts")

## How it works

### Toasts

- `@whippetHead` links a small script (about 2 kB gzipped) on every page when `toasts` is on. It adds a `role="status"` region to the page as it loads, so screen readers announce each message without moving focus.
- Each `toast` event that reaches `window` becomes a toast: `dispatch("toast", ...)` from any live component, or a `CustomEvent("toast", { detail })` of your own. The detail is a string or `{ message, tone, duration }`.
- `toast()` from `whippet-lang/client` works in handlers and scripts, with or without the option. Its code comes with the page's client bundle, only on pages that call it.
- A toast closes after its duration. The time stops while the pointer or the focus is on the region. Each toast has a close button, and Escape closes the focused one.

### Confirm

- `confirm(message, options)` opens a `<dialog>` with `showModal()`: the rest of the page is inert, Escape answers "no", and focus starts on the cancel button, so a quick Enter never confirms by accident.
- When the dialog closes, focus goes back to the element that had it, and the promise resolves to `true` or `false`.
- Default button labels follow the page's `lang` (English, German, French, Spanish, Italian, Dutch and Portuguese). Pass your own words for other languages.
- Importing `confirm` replaces `window.confirm` in that template only.

Both fade in briefly, and not at all with `prefers-reduced-motion`.

## Options

| Option   | Type      | Default | Example        |
| -------- | --------- | ------- | -------------- |
| `toasts` | `boolean` | `false` | `toasts: true` |

`toast(message, options)`:

| Option         | Type                                          | Default                          | Example                     |
| -------------- | --------------------------------------------- | -------------------------------- | --------------------------- |
| `tone`         | `"info"`, `"success"`, `"warning"`, `"error"` | `"info"`                         | `{ tone: "error" }`         |
| `duration`     | `number` (ms), `0` to stay open               | `5000`                           | `{ duration: 0 }`           |
| `dismissLabel` | `string`                                      | "Dismiss" in the page's language | `{ dismissLabel: "Close" }` |

`confirm(message, options)`:

| Option         | Type                    | Default                         | Example                      |
| -------------- | ----------------------- | ------------------------------- | ---------------------------- |
| `title`        | `string`                | none: the message names it      | `{ title: "Delete note" }`   |
| `confirmLabel` | `string`                | "OK" in the page's language     | `{ confirmLabel: "Delete" }` |
| `cancelLabel`  | `string`                | "Cancel" in the page's language | `{ cancelLabel: "Keep it" }` |
| `tone`         | `"default"`, `"danger"` | `"default"`                     | `{ tone: "danger" }`         |

## Security

Messages are text, never HTML. The styles go in through the CSSOM (`adoptedStyleSheets`) and the buttons sit in a `<form method="dialog">`, so a strict `script-src 'self'` and `style-src 'self'` allow both.

## Limits

- The region sits in the bottom right corner; restyle it with the `[data-w-toasts]` and `[data-w-toast]` selectors.
- On the server `toast()` does nothing and `confirm()` resolves to `false`.
- A toast that is open when the page swaps (smooth navigation) goes with the old page.
