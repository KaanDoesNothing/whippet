---
title: Offline queue
description: "Tell visitors when they are offline, and let chosen actions wait for the connection with .queue: sent in order when it returns, conflicts reported as usual."
imports:
  Snippet: ../../../components/Snippet.whip
---

On a train or a weak connection, an action can fail only because the network is gone. Add `.queue` to a handler and that action waits instead: it is sent when the connection returns, in the order the visitor made it. An element with `data-offline` is shown while the browser is offline.

The todo example's `/helpers/tasks` page queues new tasks:

::Snippet(file="examples/todo/app/components/helpers/Tasks.whip")

- `on:submit.prevent.queue={add()}` queues `add` when the server cannot be reached.
- `p#offline-note(data-offline hidden role="status")` appears while offline and disappears when the connection is back.

## How it works

1. A queued action that cannot reach the server shows no error. It waits for the browser's `online` event, or tries again after 2, 4, 8… up to 60 seconds, since `online` can come late.
2. It is sent again with the field values it was first sent with. Values typed since then go with the next action.
3. A component sends its requests one after another, so every later action of that component waits behind the queued one and the server receives them in order.
4. When it finally arrives, the server answers as usual. A refusal, such as a `fail()` because someone else changed the data meanwhile, shows the usual message: conflicts are ordinary errors.
5. While it waits, the call is pending, so [optimistic expressions](/guides/optimistic-updates) keep showing it.
6. While the browser is offline, every `[data-offline]` element is shown. A page that queues actions but has no such element gets a built-in message at the top of the page, announced by screen readers: "You are offline. Changes will be sent when the connection is back.", then "Back online." for three seconds.

Actions without `.queue` behave as before: the visitor sees "Could not reach the server" with **Try again**.

## Options

| Write | Effect |
| --- | --- |
| `on:submit.queue={add()}` | Queues this action while the server cannot be reached. |
| `data-offline` | On any element: shown while offline, hidden otherwise. Put `hidden` on it for the first render, and `role="status"` so the change is announced. |
| `[data-whippet-offline]` | A CSS selector for the built-in message, to restyle it. |

## Security

Queue only actions that are safe to send late and, if the first attempt reached the server before the connection dropped, twice. Make such actions idempotent (for example, ignore a task with the same title added in the last minute) before marking them. Payments and other one-time actions should not be queued.

## Limits

- The queue lives in the page: closing or reloading it drops queued actions. They are not written to storage, because the snapshot and session they belong to may be stale by the next visit.
- The browser's online state only knows about the local network. A server that is down is found by the failed request, and the queued action keeps retrying with growing waits.
- Each component has its own queue; two components do not wait for each other.
- The page loads the helper script only when its first render uses `.queue` or `data-offline`. Keep such an element in the first render (hidden with `show` if needed).
