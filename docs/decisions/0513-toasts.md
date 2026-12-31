# 0513: Built-in toasts

**Status:** accepted, 2026-12-30. Implements the toast half of item 2 of [0015](0015-quality-of-life-helpers.md).

## Decision

- **`toasts: true`** (plugin option and `defineConfig` key, boolean only for now) makes `@whippetHead` link the toasts
  script on every page (0517). The script adds the region as the page loads, so the live region exists before the
  first message, and shows a toast for every `toast` event that reaches `window`: `dispatch("toast", detail)` from any
  action (the event bubbles from its component) or a `CustomEvent`. The detail is a string or `{ message, tone?, duration? }`; anything
  else is ignored.
- **`toast(message, options)`** from `whippet-lang/client` works with or without the option, in browser code (0511)
  and scripts. Its code comes with the page's client bundle. Both copies share one region through a `globalThis`
  symbol and find it again by `[data-w-toasts]` after a page swap.
- **Accessibility.** One `div` with `role="status"`, `aria-live="polite"` and a translated `aria-label`; each toast is
  a `div` with its text and a close button ("Dismiss"). Timers pause while the pointer or the focus is in the region;
  Escape closes the focused toast; closing the focused toast moves focus to the next one. Tones (`info`, `success`,
  `warning`, `error`) change the colour only; all are announced politely.
- **Duration** 5 s by default, `0` keeps a toast open.

## Not chosen

- **Rendering the region in `@whippetHead`:** it writes into `<head>`, and the region belongs in `<body>`.
- **`role="alert"` for errors:** a second live region for one tone; polite announcements do not interrupt typing.
