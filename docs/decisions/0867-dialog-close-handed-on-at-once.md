# 0867: A dialog's close reaches its handlers at once

**Status:** accepted, 2027-01-01. Fixes the gap [0845](0845-firefox-and-webkit.md) left open, next to
[0681](0681-stale-dialog-close-events.md). Concerns the `dialog(modal show={open} on:close={open = false})` pattern of
[0272](0272-client-runtime-behavior.md) and [0671](0671-events-and-bindings-on-calls.md). No syntax change, no new
dependency.

## Problem

CI failed the islands test "the modal traps focus, closes on Escape, and gives focus back" (Linux, Chromium): after
Escape, Enter on the opener did not open the dialog again.

Escape, a `form method="dialog"` and `dialog.close()` close a dialog at once, but the browser fires its `close`
event in a task of its own, and Chromium runs a key pressed meanwhile first. Enter's click then ran `open = true`
while the state was still `true`, because `on:close={open = false}` had not run: nothing changed, so `show` did
nothing. The late `close` then set `open = false`, and the dialog stayed closed. 0845 had seen this in the `client`
test and made the test wait, judging that no person is that fast. A keyboard user who presses Escape and Enter
together is, and so is code that closes a dialog and sets its state in the same task.

## Decision

The core's event delegation (`client/handlers.ts`) hands a dialog's `close` on as soon as the runtime can see the
dialog closed, not when the browser gets round to it:

- From the first `listen()`, a `MutationObserver` watches the `open` attribute in the whole document. The browser
  removes it when the dialog closes, whatever closed it, and the observer runs in the microtask after, before any
  other task such as the next key.
- Each handler the runtime runs first takes the observer's pending records, so a click in the same task as a
  `close()` sees the state after the close too.
- For a closed `<dialog>` with handlers (`data-w-on`), the runtime dispatches a `close` event on it, which runs its
  `on:close` and gives focus back (0323) as the browser's would. It counts the closes it handed on; a listener on
  `window`, in the capture phase, stops the browser's own `close` for each of them before any other listener sees
  it, so every handler runs once per close.
- A dialog closed and opened again before the microtask gets no `close`; the browser's stale ones are dropped as
  well, as 0681 already did.

Tests: `examples/todo/test/client.e2e.ts` presses Escape then Enter with no wait, presses Enter on a
`method="dialog"` form's button then Enter again, and closes the dialog by the form or with `close()` and clicks the
opener in one task; each time the dialog must open and stay open, and close again from its own button. They pass
in Chromium, Firefox and WebKit. Without the change all of them fail in Chromium and WebKit; Firefox runs the
`close` task before the next key, so there only the same-task test fails. The `client` test no longer waits for `close`, and the
islands test is unchanged.

The core runtime grows by 242 bytes compressed (10,868 to 11,110 bytes gzip); the dialog chunk is unchanged, and
`bun bench/run.ts --check` passes.

## Rejected

- **Handling `cancel` only.** It is synchronous, but only for Escape (and a close request), not for a form or
  `close()`, and a `cancel` handler can keep the dialog open.
- **Reopening when the state is written `true` while the dialog is closed.** Writing an equal value is not a change
  for the signals, so every write would need to be watched, for `show` only; and until then any other handler
  would still read `open` as `true` for a closed dialog.
- **Waiting for `close` in the tests.** The race is in the product, as 0681 said of its own case.
