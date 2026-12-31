# 0621: One verb per kind of delivery

**Status:** accepted, 2026-12-31. Part of [0620](0620-public-api-audit.md). No rename: the names were already
distinct; this record fixes their meaning so new features pick the right one.

## Decision

Six verbs send something somewhere. Each has one meaning, and a new feature that sends something uses the verb whose
meaning fits rather than adding a synonym.

| Verb                                                          | From                         | Sends               | To                                                                | Runs                                           |
| ------------------------------------------------------------- | ---------------------------- | ------------------- | ----------------------------------------------------------------- | ---------------------------------------------- |
| `enqueue(job, payload)`                                       | `whippet-lang/jobs`          | a job               | a queue backend, then one worker                                  | later, at most once successfully, with retries |
| `emit(event, payload)`                                        | `whippet-lang/events`        | an app event        | every listener of that event (in process, or queued as jobs)      | now, or as jobs for queued listeners           |
| `notify(users, notification, data)`                           | `whippet-lang/notifications` | a notification      | each recipient, through its channels (`mail`, `database`, `push`) | now, or as jobs                                |
| `publish(topic, detail?)`                                     | `whippet-lang/realtime`      | a refresh signal    | every open page listening to the topic (`listen` lines, sockets)  | now, never stored                              |
| `sendEmail(Component, props, options)`, `ctx.email.send(...)` | `whippet-lang/email`         | one email           | its recipients, through the transport                             | now, or as the job `email:send`                |
| `dispatch(name, detail?)`                                     | `@client` code               | a DOM `CustomEvent` | the element and its ancestors in the browser                      | now, in the browser                            |

- `enqueue` is "do this work later"; it never fans out. `emit` is "this happened"; it fans out to listeners and does
  not know them. `notify` is "tell this person"; it fans out to the channels of each recipient it names.
- `publish` is the only server verb that reaches browsers. Pages render again with their own loads and guard; only
  `detail` travels as-is (a `whippet:push` event), so it must hold nothing private (0420).
- Model events (`model:<name>` topics, 0555) are `publish` calls the data layer makes after a commit; app code that
  wants "a post was created" as an event uses `emit` in its own code.
- `dispatch` stays the browser's, which is why jobs use `enqueue` (0570).

## Consequences

- The conventions' "plain verbs" list says this in one line per verb, and the events, notifications, queues and
  real-time guides link to each other where a reader could pick the wrong one.
- No `send`, `trigger`, `fire` or `broadcast` verbs: they would duplicate one of these.
