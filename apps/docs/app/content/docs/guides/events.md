---
title: Events
description: "defineEvent names what happened, listeners in app/listeners react to it, and emit() runs them inline or as background jobs."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

An event says that something happened, such as "a user registered", without knowing who cares. Listeners in `app/listeners` react to it: send a welcome email, write an audit log, update a counter. The code that emits the event stays short, and each reaction lives in its own file. Name the event and its payload with `defineEvent` from `whippet-lang/events`:

::Snippet(file="framework/app/events.ts")

Listen to it, inline or queued:

::Snippet(file="framework/app/listeners/send-welcome.ts")

::Snippet(file="framework/app/listeners/audit.ts")

And emit it where it happens:

::Snippet(file="framework/app/api/register.ts")

## How it works

1. When the app starts, every file in `app/listeners` (subfolders too; files starting with `_` are helpers) is imported. A file default-exports one `defineListener(event, handler, options)` or an array of them.
2. `emit(event, payload)` checks the payload against the event's `t` schema, then runs the listeners of that event in the order of their ids.
3. An inline listener runs inside `emit`: `emit` resolves after it. A listener that throws stops the ones after it, and `emit` rejects with its error, so a failure is never silent.
4. A queued listener (`{ queued: true }`) becomes a [job](/guides/queues-and-jobs) named `listener:<id>`: `emit` stores it and a worker runs the handler, with `retries`, `backoff` and `timeout` as for any job. Its payload must be plain JSON.

A listener's id is its file's path in `app/listeners` without `.ts`, with `/` written as `:` (`users/welcome.ts` is `users:welcome`), and `.0`, `.1` and so on for the items of an array. The handler receives the payload and `{ event }`, the event's name.

`emit` also accepts an event name as a string, for events without a schema, such as the events a data model emits. The DevTools Jobs tab lists the events emitted lately, with how many listeners ran and how many were queued.

## Options

`defineEvent(name, schema?)`: `name` is letters, digits and `:._-` (`"user.registered"`); `schema` is a `t` schema for the payload.

`defineListener(event, handler, options)`:

| Option    | Type      | Default       | Example        |
| --------- | --------- | ------------- | -------------- |
| `queued`  | boolean   | `false`       | `true`         |
| `retries` | 0 to 100  | `3`           | `5`            |
| `backoff` | duration or `{ type, delay, max, factor }` | as for jobs | `"30s"` |
| `timeout` | duration  | `"60s"`       | `"2m"`         |
| `queue`   | string    | `"default"`   | `"audit"`      |

`retries`, `backoff`, `timeout` and `queue` apply to queued listeners.

## Limits

- `emit` tells listeners that something happened. To run one piece of work later use [`enqueue`](/guides/queues-and-jobs), to tell a person use [`notify`](/guides/notifications), and to refresh open pages use [`publish`](/guides/real-time).
- Listeners are found when the app starts. `addListener(id, listener)` registers one from code, for example in a module.
- Inline listeners add their time to `emit`: queue anything slow.
- Queued listeners run at least once, like every job.
