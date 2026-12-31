# 0532: Undo is the `.undo` modifier

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0530](0530-app-helpers-script.md).

## Decision

`on:click.undo={remove(todo.id)}` delays the action: the browser shows a toast with the element's `data-undo` text
(default "Done.") and an **Undo** button, and sends the action when the time is up (five seconds, or
`.undo.10s`). Undo cancels it; nothing reaches the server. During the window the call is pending, so
`show={!pending(remove, todo.id)}` hides the row at once (0531) and brings it back after Undo.

The client-side delay was chosen over a server-side soft delete with an undo action because it needs nothing from
the app: no `deletedAt` column, no clean-up task, no second action. Apps that must keep deleted rows (audits,
restore later) still write a soft delete and an `undo` action themselves; the guide shows the trade-off.

## Behavior

- The toast goes into the page's toast region (0513, `mountToasts` from `src/client/toast/toaster.ts`, used as is),
  a polite `role="status"` region, so it is announced and pauses while hovered or focused (WCAG 2.2.1).
- Dismissing the toast (its × button or Escape) sends the action at once: dismissing means "keep the change".
- **Focus:** when a keyboard user (the element matched `:focus-visible`) started it and the element is gone
  (the row was hidden), focus moves to **Undo** instead of falling to the page. After Undo it returns to the
  element. Pointer users are not interrupted.
- Hiding the page (switching tabs, closing it, navigating away) sends the action at once, while the page can.
- The script holds the call through the runtime's `whippet:hold` event (0530). It finds the element (for
  `data-undo` and focus) itself, as the element of the last click or submit with a handler.
- Without the helpers script the action is sent at once, as without the modifier.
- Only handlers that call one action carry their modifiers to it. A handler with client statements and an action
  call (`on:click.undo={open = false; remove(id)}`) sends the action at once.

## Limits

- A delayed action runs after the window, behind any action started later. The order is by sending time.
- Closing the browser in the window may lose the action if the browser kills the request; the guide says to use a
  soft delete where that matters.
