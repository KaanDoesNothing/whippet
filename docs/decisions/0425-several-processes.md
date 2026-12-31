# 0425: Several processes: brokers

**Status:** accepted, 2026-12-30.

`publish()` reaches the streams and sockets of its own process by default (`memoryBroker()`). A deployment with
several processes needs a broker that carries each message to every process:

```ts
interface PushBroker {
  publish(message: { topic: string; detail: unknown }): void | Promise<void>;
  subscribe(deliver: (message: { topic: string; detail: unknown }) => void): () => void;
}
```

It is set with the plugin's `realtime.broker` option or `setBroker()` from `whippet-lang/realtime`. Every process,
the publisher included, must receive each message once; the hub delivers only what the broker delivers. Malformed
messages (a bad topic) are dropped, since a broker channel may be shared.

## Redis

The storage layer's Redis driver (0404) uses `Bun.RedisClient`, which also has `publish` and `subscribe`. A broker
over it is a few lines: one client publishes `JSON.stringify(message)` on a channel such as `whippet:push`, and a
second client in subscriber mode subscribes and calls `deliver(JSON.parse(text))`. It is not shipped yet because no
Redis server is available to test it; it belongs next to the driver as `redisBroker()` once it can be tested against
a real server, as 0404's tests are. Replay ids stay per process, so a stream that reaches another process after a
reconnect refreshes everything (0423).

**Update (0706):** `redisBroker()` and `postgresBroker()` now ship, with `realtime: { broker: "redis" | "postgres" | { url } }`; see [0706](0706-shared-real-time-broker.md).
