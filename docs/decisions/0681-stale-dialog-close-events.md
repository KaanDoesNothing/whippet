# 0681: A dialog's stale close event does not run its handlers

**Status:** accepted, 2026-12-31. Concerns the `dialog(modal show={x} on:close={x = false})` pattern of
[0272](0272-client-runtime-behavior.md) and the CommandPalette ([0527](0527-command-palette.md)).

## Problem

`HTMLDialogElement.close()` closes the dialog at once, but the browser fires its `close` event in a task of its own.
When the dialog opens again before that task runs, the event arrives while the dialog is open. The documented
pattern `on:close={open = false}` then sets the state to closed, and `show` closes the dialog that was just opened.

The shadcn example's e2e test hit this about 3 times in 8 runs. Choosing a theme command closes the command menu.
The test waited for the dark theme, which is set in the same click, then pressed Ctrl+K. When the close event was
still queued, Ctrl+K opened the menu and the late event closed it again. A visitor who presses Ctrl+K quickly
after choosing a command hits it the same way, and so does any page that reopens a dialog from code right after
closing it.

## Decision

The core's event delegation (`client/handlers.ts`) drops a `close` event whose target is a `<dialog>` that is open
when the event is dispatched: none of the page's `on:close` handlers run for it. The event describes a closing
that the dialog has already undone. When the dialog closes again later, it gets a new `close` event, and that one
runs the handlers.

## Rejected

- **Fixing each component (`on:close={if (!dialog.open) open = false}`).** Every page that follows the documented
  pattern has the same race, and a user should not need to know about the browser's task ordering.
- **Making the test wait for the close event.** The race is in the product. The test was right to press Ctrl+K as
  soon as the theme changed.
