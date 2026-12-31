# 0536: The offline indicator and the `.queue` modifier

**Status:** accepted by the lead, 2026-12-31 (the user delegated design choices; see 0008). Part of [0530](0530-app-helpers-script.md). Closes the "no offline
queue" gap of [0190](0190-browser-runtime.md).

## Queue

An action is queued only when its handler says so: `on:submit.prevent.queue={add()}`. When the server cannot be
reached, the runtime fires `whippet:hold` with `offline: true` (0530) and the helpers script holds a queued call,
so it does not show the "Could not reach the server" message. It waits for the browser's
`online` event (or 2, 4, 8… up to 60 seconds, since `online` can come late) and is sent again with the values it
was first sent with. Because a component's requests run one after another (0190), every later call of that
component waits behind it, so the calls reach the server **in order**.

- **Opt-in per action.** The default is unchanged: an action that fails offline shows the message with **Try
  again**. Sending an action twice is harmless only when the action is idempotent, and only the author knows; a
  non-idempotent action is queued only when marked, and the guide says to make such actions idempotent (for
  example by checking for a duplicate) before marking them.
- **Conflicts surface as normal errors.** When the queued call finally reaches the server, a refusal (`fail()`,
  a 4xx, a guard) is handled exactly like any other answer.
- A queued call stays pending (0531) while it waits, so optimistic expressions keep showing it.
- Only the browser's memory holds the queue: closing the page drops it. Nothing is written to storage, because a
  snapshot (and the session it belongs to) may be stale by the next visit.

## Indicator

While the browser is offline, every element with `data-offline` is shown (its `hidden` removed) and hidden again
when it is back. A page without such an element that has a queued action gets a built-in message instead: a
`role="status"` region at the top of the viewport saying "You are offline. Changes will be sent when the
connection is back.", then "Back online." for three seconds. It is empty, not hidden, when there is nothing to say,
so screen readers announce its first message; it is styled through the CSSOM (`[data-whippet-offline]` restyles it).

## Limits

- `navigator.onLine` only knows about the local network. A server that is down while the browser is online is
  found by the failed request; the queued action then retries with back-off.
- One queue per component; two components queue independently.
