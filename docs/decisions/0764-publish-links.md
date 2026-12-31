# 0764: Linking `publish()` to the refreshes it causes

**Status:** accepted, 2026-12-31. Item 4 of [0020](0020-next-wave.md). Closes gap 5 of
[0729](0729-devtools-waterfall-overhead-and-gaps.md); touches the push protocol of [0424](0424-push-client.md).

## Decision

- `publish(topic, detail)` stores the `traceparent` of the current span with the message (`PushMessage.trace`)
  when that span is sampled. The memory broker passes it along; the Redis and Postgres brokers serialize it next to
  topic and detail and keep it on receipt only when it parses as a valid `traceparent`. The hub keeps it with the
  delivered message in its recent list.
- The push stream already sends each refresh event with its event id (`<epoch>-<seq>`, 0423). The push client now
  hands that id to the roots it refreshes (the `REFRESH` event's `detail`), and the component sends the newest one
  with its refresh request (`{ refresh: true, event }`).
- The action endpoint, when tracing is on, looks the id up in this process's hub (`publishedBy`): same epoch, a
  message still kept, with a trace. The `live refresh` span then gets a **link** to the publishing span, as the
  messaging conventions recommend for work caused by a message; it stays the child of its own request.

## Why the id and not the traceparent in the browser

The trace context never reaches the browser: a refresh caused by one visitor's action runs on other visitors'
pages, and trace ids (which equal request ids, 0723) of someone else's request have no business there. The event id
is already sent and is meaningless outside the process. A forged or stale id finds nothing, or a link to a span the
page's own stream announced; a link carries no authority.

## Limits

- Under `--workers`, the refresh request may reach another worker than the one serving the stream; its hub has
  another epoch, so no link. A shared broker does not help, since each hub numbers messages itself.
- Several publishes coalesced into one event (within the stream's 100 ms window) link only the newest.
- A refresh after a reconnect that replays missed messages carries the newest replayed id; one that refreshes
  everything because the id was unknown carries the process's newest id, which may link to a publish on another
  topic. A link is a hint for the reader of a trace, so this was left as it is.
- Polling (`refresh every`) refreshes have no publish and no link.

The browser runtime grows by about 65 bytes gzipped (10,561 to 10,626 on this machine), the push script by 4.
