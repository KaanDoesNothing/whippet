# 0421: `publish(topic, detail?)` and the in-process hub

**Status:** accepted, 2026-12-30.

`whippet-lang/realtime` exports `publish(topic, detail = null)`, a plain verb (conventions.md) callable anywhere on
the server: an action, a server route, a task. It is module-level rather than on `ctx` because tasks and scripts
have no request, and it needs none: it only names a topic.

- A topic is 1 to 200 characters without whitespace or control characters. `detail` must be JSON (`assertJson`) and
  at most 16 KiB, because it goes to every subscriber's browser. Both are checked synchronously and throw a
  developer error.
- The hub is one per process, kept on `globalThis` under `Symbol.for("whippet.realtime.hub")`, so the plugin's and
  the app's copies of the module share it. Two apps in one process share topics; their tokens are still signed per
  app.
- `publish` hands the message to the broker (0425); the hub delivers only what the broker delivers, so with a shared
  broker every process, this one included, hears each message exactly once.
- The hub keeps the last 512 messages with a per-process sequence number and a random epoch, for streams that
  reconnect (0423). Event ids are `<epoch>-<seq>`.
- A subscriber that throws is logged and does not stop the others.
