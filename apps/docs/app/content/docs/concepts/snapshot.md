---
title: The snapshot
description: "How a live component keeps its state: signed, not encrypted, and replayable until it expires."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

::Callout(title="Signed, not encrypted" tone="warning")
  **Anyone who receives the page can read a snapshot.** The signature stops them from changing it, not from reading it. Never put a password, a token, an API key or another user's data in a live component's state or props. The ESLint rule [no-sensitive-state](/tooling/eslint/no-sensitive-state) flags names such as `password` and `token`, but only you know what is sensitive.

A live component is a component with `@server`. The server renders it, and the browser can call its actions. Between two actions the server keeps nothing: everything it needs to carry on is in the **snapshot**, which the page holds and sends back with the next action. That is why a live component needs no session store, no sticky load balancing and no open connection.

## What a snapshot holds

The component is rendered inside one root element, whose `data-whippet` attribute is the snapshot. It is two base64url strings joined by a dot: a JSON payload, and its HMAC-SHA-256 signature. Decoded, the payload of a todo list looks like this:

::Snippet(file="concepts/snapshot-payload.json")

| Field | Meaning |
| --- | --- |
| `c` | The component id: its project-relative path without extension. Importing a live component registers it under this id, so the server can find it again. |
| `i` | The instance id, random per first render and kept across actions, so two copies of one component on a page stay apart. |
| `b` | The build id of the server that rendered it. A snapshot from another build gets `409` and the page reloads, because the component's code may have changed. |
| `p` | The props of the first render. Actions see the same props every time. |
| `s` | The state after the last render: every `state` line, schema-backed or not. |
| `u` | The identity it was rendered for: the `identity` option, by default the session's public id, else `"guest"`. |
| `t`, `x` | When it was issued and when it expires, in seconds since 1970. The default lifetime is two hours (`live.expiry`). |

Loads are not in it. They run again before every render, on the server, and never reach the browser unless the template prints them.

## Only JSON

Props and state travel as JSON, so they must be JSON: `null`, booleans, finite numbers, strings, arrays and plain objects. A `Date`, a `Map`, a class instance, `NaN` or a function is an error naming its path, such as `Todos state.due is a Date`, rather than something that quietly changes between the first render and the next. Store a date as an ISO string.

Keep state small. It travels with every action, and the endpoint refuses requests over `live.maxBody` (1 MiB by default). An id is better than a record: load the record from the id.

## How it is checked

The signature uses a key derived from `secret` for snapshots only, so nothing signed for a session or another purpose passes as a snapshot. It is checked with WebCrypto's verify, which compares in constant time, before the payload is even parsed. With several secrets, the first one signs and all of them verify, so rotating keys does not break open pages.

Then the expiry, the build id and the identity are checked. A snapshot rendered for one user is refused for another, and one rendered in a session stops working when that session ends: signing out takes effect on the next action.

## Replay

::Callout(title="A snapshot can be replayed until it expires" tone="warning")
  A valid snapshot stays valid until `x`, however many newer ones exist. Someone holding an old one can send it again, with its old state. Whippet cannot tell, because it keeps nothing between actions.

So an action must not trust that the state it receives is the latest, or that the user may still do what they could when the page loaded. It checks both itself, against the database:

- The guard runs before every action, not only the first render, so a revoked role takes effect at once if the guard reads it from the database.
- An action that changes a record checks its current value, as the admin example's order transition checks that an order may still move to the next status.
- Counting things in state (attempts, credits, a step of a wizard) is not a limit: an old snapshot has the old count. Keep such counters on the server.

A shorter `live.expiry` narrows the window, at the cost of reloading pages left open longer.

## Which state the browser can change

The browser sends the snapshot back unchanged, plus `bind:` values. Only state declared with a `t` schema can be bound, and only by a path a `bind:` in the template writes: when the template binds `form.name` and `form.email`, a request that sets `form.id` is refused, even though the schema declares it. The new value must match the schema, or the request is refused. State with a plain TypeScript type, such as `state page = 1`, can only change in an action, on the server.
