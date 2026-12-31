# 0576: `whippet-lang/events`: events and listeners

**Status:** accepted, 2026-12-30. Ideas from Laravel events.

- `defineEvent(name, schema?)` returns a frozen descriptor carrying the payload type, shared by the code that emits
  it and the listeners.
- `defineListener(event, handler, { queued, retries, backoff, timeout, queue })` is default-exported from
  `app/listeners/**.ts` (or an array of them). A listener's id is its file name in task style, with `.0`, `.1` for
  array items (`#` was rejected: ids become job names, which allow `:._-` only).
- `emit(event | name, payload)` checks the payload, then runs listeners in id order: inline ones awaited one by one,
  where a throw stops the rest and rejects `emit` (as in Laravel, a failing listener is never silent); queued ones
  become the job `listener:<id>` with the listener's retry settings, so their payloads must be JSON.
- A string names an event without a schema. This is the small interface model events (0550s) can use without a
  `defineEvent` per model: `emit("post.created", row)`.
- The last 50 events are kept for the DevTools Jobs tab (0579).
- `addListener(id, listener)` registers one from code (modules, tests).
