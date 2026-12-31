# 0423: The push stream

**Status:** accepted, 2026-12-30. Checked against MDN's Server-sent events page, the HTML standard's event stream
format, and Bun's `server.timeout`.

## Transport

`POST {path}/events` (`/_whippet/events`) with `{"tokens": [...], "last"?: "<event id>"}` answers
`text/event-stream`. **POST, not `EventSource`:** the tokens of up to 32 components do not fit a URL comfortably,
`EventSource` cannot send a body or headers, and it hides the status of a refused connection, which the client needs
to tell "reload" (403, 409) from "retry" (5xx, network). The body is still standard SSE (`id`, `event`, `data`,
`retry`, `:` comments). Being a POST, it gets the action endpoint's checks: origin (always, as for actions), body
size (64 KiB) and `application/json`.

## Checks, in order

Origin 403, size 413, UTF-8 and JSON 400, 1 to 32 tokens 400, every signature 400, expiry or build id 409
`{"reload": true}`, identity 403, `realtime.maxConnections` 503. Production answers are generic with an id, as in 0182.

## Events

- `open` first, with `retry: 2000` and the current event id.
- `refresh` with `data: {"r": [indexes], "e": [{topic, detail, r}]}`: the components (by their place in `tokens`) to
  refresh and the details for them. Bursts are coalesced: at most one event per 100 ms per stream and 32 details
  per event (older details are dropped; the refresh still happens).
- `: ping` every 25 seconds for proxies. Bun's 10-second idle timeout is lifted for the request.
- The stream ends when the first token expires; the client reconnects with the renewed tokens.

## Replay

`last` (or the `Last-Event-ID` header, else the oldest `l` of the tokens) is looked up in the hub: later messages on
the stream's topics are replayed in one event. An id from another epoch (a restart, another process) or older than
the kept messages refreshes every component instead: a missed update costs one extra render, never a stale page.

## Compression

The compression hook already skips `text/event-stream` (0252); the response also says `no-transform` and
`x-accel-buffering: no`.
