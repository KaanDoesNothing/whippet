---
title: Real-time updates
description: "Server push for live components with listen and publish(), and WebSocket routes with defineSocket: how they work, options, security and limits."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

A live component can be told by the server to load and render again. Give it a `listen` line naming a topic, and call `publish(topic)` from anywhere on the server: every open page showing that component refreshes, for every visitor allowed to see it, while what they are typing stays where it is. For two-way messages, a file named `socket.ts` under `app/api` is a WebSocket route.

The real-time example (`examples/realtime`) is a chat room: open it in two windows and a message sent in one appears in the other.

::Snippet(file="examples/realtime/app/components/Room.whip")

`listen "room:lobby"` subscribes the component. The `send` action stores the message and calls `publish("room:lobby", …)`; every other page with the room then runs its `load` lines and renders again, exactly as after one of its own actions.

## How it works

1. On the first render, after the guard, the server evaluates the `listen` lines and signs the topics into the component's root, with the component, the identity of the session, the build id and an expiry. Pages with such a component get a small extra script (about 1.4 kB gzipped). Other pages, and the runtime every live page loads, do not grow.
2. The script opens one connection per page for all its listening components: `POST /_whippet/events` with the signed tokens, answered with a stream of [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events).
3. `publish(topic, detail)` tells every open stream with that topic which of its components to refresh. A burst is coalesced: a stream sends at most one event every 100 ms.
4. Each named component sends a refresh to the action endpoint with its current snapshot and the values typed into its fields. The server checks the snapshot, the identity and the guard, runs the loads and renders. The page morphs the new HTML in place, as after an action: focus, the caret and typed text survive.
5. If the connection drops, the script reconnects after about 1, 2, 4… up to 30 seconds, and sends the id of the last event it saw, so the server replays what it missed. A process that does not know the id (it restarted, or it is another process) refreshes everything instead.
6. Navigating to another page closes the stream; the next page opens its own when it has listening components.

`detail` reaches the browser as a `whippet:push` event on the component, with `{ topic, detail }`.

### Topics

A topic is a string of 1 to 200 characters without spaces. A `listen` line takes one topic or a list, and may use props and `ctx`, but not state or loads. A topic can name whose data it is: a component with `guard requireUser(ctx)` and a line listening to `"orders"` and to the template string `orders:${ctx.user!.id}` refreshes on every order and on changes to the signed-in user's own.

Publishing `orders:42` refreshes only the pages of user 42. The browser never chooses a topic: it only holds the signed list the server computed.

A `listen` line also takes a model, or a table of your `defineData` object: `listen db.posts` is the topic `model:posts`, which every committed write to the posts table publishes for you. Models and strings mix in one list, such as `listen [db.posts, "news"]`. See [Live queries](/guides/live-queries).

## WebSocket routes

`app/api/chat/socket.ts` is a WebSocket route at `/api/chat/socket`. Its default export is `defineSocket({...})` from `whippet-lang/realtime`:

::Snippet(file="examples/realtime/app/api/chat/socket.ts")

| Field                                                                  | Effect                                                                                                                              |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `body`                                                                 | A `t` schema every message must match, checked without coercion. Messages are JSON text.                                            |
| `maxMessage`                                                           | Largest message, in bytes or `"16kb"`. Defaults to the `realtime.maxMessage` option (`"64kb"`).                                     |
| `rateLimit`                                                            | `{ messages, per }`, for example `{ messages: 20, per: "10s" }`. Defaults to 60 messages per 10 seconds; `false` turns it off.      |
| `upgrade(info)`                                                        | Before the connection opens, with `request`, `ctx` and `params`. Throw `Forbidden` or return `false` to refuse it with 403.         |
| `open(socket)`, `message(socket, data)`, `close(socket, code, reason)` | The connection's events. `socket` has `send(value)`, `close()`, `subscribe(topic)`, `unsubscribe(topic)`, `ctx`, `params` and `id`. |

`socket.subscribe(topic)` forwards every `publish(topic, detail)` to the socket as `{ "topic": …, "detail": … }`.

## Options

| Option                    | Default           | Effect                                                                           |
| ------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| `realtime.maxConnections` | `10000`           | Open push streams per process; more get 503 and retry later.                     |
| `realtime.maxMessage`     | `"64kb"`          | Largest WebSocket message for routes that do not set their own.                  |
| `realtime.broker`         | this process only | `"redis"`, `"postgres"`, `{ url, channel }` or a broker object. See below.       |
| `realtime: false`         |                   | No push stream: components with `listen` render but never refresh by themselves. |

The refresh requests go through `live.rateLimit` with an empty action name, and through `live.expiry`: a page whose snapshot expired reloads on the next push, as it would on the next click.

## Several processes

`publish()` reaches the streams and sockets of the process it runs in. With several processes or machines (see [Scaling](/guides/scaling)), set a broker that carries every message to every process, the publisher included:

::Snippet(file="framework/config-scaling.ts")

- `"redis"` uses `REDIS_URL` and the channel `whippet:push`; `"postgres"` uses `DATABASE_URL`, `LISTEN`/`NOTIFY` and the channel `whippet_push`. `{ url, channel }` picks one by the address's scheme. Both use clients built into Bun.
- `redisBroker()` and `postgresBroker()` from `whippet-lang/realtime` take the same options, or clients of your own. A broker object of your own is `{ publish(message), subscribe(deliver) }`; every process must hear every message once, including its own.
- [Live queries](/guides/live-queries) publish model changes through the same broker, so a write on one process refreshes the pages on all of them.
- Event ids are per process: a stream that reconnects to another process refreshes all its components once instead of replaying what it missed.
- Postgres refuses notifications of 8000 bytes or more; larger messages go through a small table, `whippet_push_messages`, and keep their order.

## Security

- Tokens are signed, and tied to the session's identity and the build. A forged token gets 400, another visitor's token 403, an expired token or one from another build 409 (the page reloads).
- A push carries no data a visitor could not load: it only asks the component to refresh, and the refresh runs the guard again. A visitor who lost access gets 403 on the refresh.
- `detail` is sent to every subscriber of the topic. Keep it small and free of anything a subscriber may not see.
- The WebSocket upgrade gets the same cross-site check as actions (browsers do not apply CORS to WebSockets), with `crossSite.allowOrigins`.
- A WebSocket keeps the `ctx` of its upgrade. Check permissions in `message` when they may change while it is open.

See [the security model](/concepts/security) for the full list.

## Limits

- `publish` only refreshes pages that are open and stores nothing. For work that must happen use [`enqueue`](/guides/queues-and-jobs), for reactions to something that happened [`emit`](/guides/events), and to tell a person, even when no page is open, [`notify`](/guides/notifications).
::Callout(title="One process by default" tone="warning")
`publish()` reaches the streams and sockets of the process it runs in. With several processes behind a load balancer, set `realtime.broker`; see [several processes](#several-processes).

- Redis pub/sub and Postgres notifications are not stored: a process that is reconnecting to the broker misses what was published meanwhile, and its pages catch up at the next change or reconnect.

- One stream per page, for at most 32 listening components; a component listens to at most 16 topics.
- A refresh costs one action request per component. For thousands of viewers of one topic, publish less often or coalesce on your side.
- Events kept for reconnecting streams: the last 512 per process.
- `whippet dev` passes streams and WebSockets through to the app; restarting the app closes them, and they reconnect.
- WebSocket routes do not run `_middleware.ts`; authorize in `upgrade`.
- Messages are text; binary messages close the socket with 1003.
