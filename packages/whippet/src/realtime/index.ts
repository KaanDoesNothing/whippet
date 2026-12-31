/**
 * `whippet-lang/realtime`: server push (decisions 0420 to 0425) and WebSocket routes (0426, 0427).
 *
 * - `publish(topic, detail?)` refreshes every live component with a matching `listen` line, on every open page,
 *   and reaches WebSocket routes that subscribed to the topic.
 * - `defineSocket({...})` declares a WebSocket route in `app/api/**\/socket.ts`.
 * - `setBroker(broker)` carries `publish()` between processes (the default reaches this process only);
 *   `redisBroker()` and `postgresBroker()` are the built-in ones (decision 0706).
 *
 * @example
 * ```ts
 * import { publish } from "whippet-lang/realtime";
 * publish("orders", { id: 7 });
 * ```
 */
export { memoryBroker, publish, setBroker } from "./hub";
export { postgresBroker, redisBroker } from "./brokers";
export type { PostgresBrokerOptions, PostgresPubSubLike, RedisBrokerOptions, RedisPubSubLike } from "./brokers";
export type { PushBroker, PushMessage } from "./hub";
export type { BrokerOption, RealtimeOptions } from "./config";
export { defineSocket } from "./socket";
export type { DefinedSocket, Socket, SocketDefinition, SocketRateLimit, SocketUpgrade } from "./socket";
