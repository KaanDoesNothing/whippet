/**
 * WebSocket routes (decisions 0426 and 0427): `app/api/**\/socket.ts` exports `defineSocket({...})` as its
 * default, and the plugin serves it at the file's URL (`app/api/chat/socket.ts` is `/api/chat/socket`).
 *
 * Before the upgrade: the origin (same rules as 0102, for GET too), then the route's `upgrade` hook with the
 * request's `ctx`. Every message: size, rate limit, JSON, the `body` schema; a message that fails closes the
 * socket with the matching close code. Messages are JSON both ways.
 */
import type { Static, TSchema } from "elysia";
import { pathToFileURL } from "node:url";
import { matches } from "../live/schema";
import { isForbidden, Forbidden } from "../server/forbidden";
import { parseSize, type SizeString } from "../server/size";
import { parseDuration, type DurationString } from "../session/duration";
import type { ResolvedContext } from "../session/types";
import { isTopic, subscribeTopics } from "./hub";

/**
 * What `upgrade` receives: the request, its resolved `ctx` and the route's parameters.
 *
 * @example
 * ```ts
 * const upgrade = ({ ctx }: SocketUpgrade) => ctx.user !== null;
 * ```
 */
export interface SocketUpgrade {
  readonly request: Request;
  readonly ctx: ResolvedContext;
  readonly params: Readonly<Record<string, string | undefined>>;
}

/**
 * One open connection, as the route's hooks see it.
 *
 * @example
 * ```ts
 * const open = (socket: Socket) => socket.subscribe(`room:${socket.params.room ?? ""}`);
 * ```
 */
export interface Socket {
  /** Unique per connection. */
  readonly id: string;
  /** The request's resolved context at the upgrade. It is not resolved again while the socket is open. */
  readonly ctx: ResolvedContext;
  readonly params: Readonly<Record<string, string | undefined>>;
  /** Sends a JSON value. */
  send(data: unknown): void;
  /** Closes the connection, by default with 1000 (normal). */
  close(code?: number, reason?: string): void;
  /** Forwards every `publish(topic, detail)` to this socket as `{ "topic": …, "detail": … }`. */
  subscribe(topic: string): void;
  unsubscribe(topic: string): void;
}

/**
 * Messages per time window one connection may send; more close it with 1008.
 *
 * @example
 * ```ts
 * const limit: SocketRateLimit = { messages: 20, per: "10s" };
 * ```
 */
export interface SocketRateLimit {
  readonly messages: number;
  readonly per: number | DurationString;
}

/**
 * The argument of {@link defineSocket}.
 *
 * @example
 * ```ts
 * const definition: SocketDefinition<typeof Chat> = { body: Chat, message: (socket, data) => socket.send(data) };
 * ```
 */
export interface SocketDefinition<Body extends TSchema = TSchema> {
  /** `t` schema of every incoming message, checked without coercion. Without it messages are any JSON. */
  readonly body?: Body;
  /** Largest message in bytes or `"16kb"`; larger ones close the socket with 1009. Defaults to `realtime.maxMessage`. */
  readonly maxMessage?: number | SizeString;
  /** Defaults to 60 messages per 10 seconds. `false` turns it off. */
  readonly rateLimit?: SocketRateLimit | false;
  /** Runs before the upgrade. Throw (`Forbidden`, `redirect`) or return `false` to refuse it with 403. */
  readonly upgrade?: (info: SocketUpgrade) => unknown;
  readonly open?: (socket: Socket) => void | Promise<void>;
  readonly message?: (socket: Socket, data: Static<Body>) => void | Promise<void>;
  readonly close?: (socket: Socket, code: number, reason: string) => void | Promise<void>;
}

const SOCKET = Symbol.for("whippet.socket");

/**
 * A WebSocket route, made by {@link defineSocket}.
 *
 * @example
 * ```ts
 * const route: DefinedSocket = defineSocket({ open: (socket) => socket.send("hi") });
 * ```
 */
export interface DefinedSocket {
  readonly [SOCKET]: true;
  readonly definition: SocketDefinition;
}

/**
 * Declares a WebSocket route. Export it as the default of `app/api/**\/socket.ts`. It starts nothing: the plugin
 * serves it.
 *
 * @example
 * ```ts
 * // app/api/rooms/[room]/socket.ts
 * import { t } from "elysia";
 * import { defineSocket, publish } from "whippet-lang/realtime";
 *
 * export default defineSocket({
 *   body: t.Object({ text: t.String({ minLength: 1, maxLength: 500 }) }),
 *   upgrade: ({ ctx }) => ctx.user !== null,
 *   open: (socket) => socket.subscribe(`room:${socket.params.room ?? ""}`),
 *   message: (socket, data) => publish(`room:${socket.params.room ?? ""}`, { text: data.text }),
 * });
 * ```
 */
export function defineSocket<Body extends TSchema = TSchema>(definition: SocketDefinition<Body>): DefinedSocket {
  // The hooks only ever receive values checked against `body`; widening the schema parameter is safe.
  return Object.freeze({ [SOCKET]: true as const, definition: definition as unknown as SocketDefinition });
}

/**
 * Whether a value is a {@link DefinedSocket}.
 *
 * @example
 * ```ts
 * isDefinedSocket(defineSocket({})); // true
 * ```
 */
export function isDefinedSocket(value: unknown): value is DefinedSocket {
  return typeof value === "object" && value !== null && SOCKET in value;
}

/**
 * Whether a server route file is a WebSocket route: its name is `socket.ts` or `socket.js`.
 *
 * @example
 * ```ts
 * isSocketFile("/repo/app/api/chat/socket.ts"); // true
 * ```
 */
export function isSocketFile(file: string): boolean {
  return /[\\/]socket\.[jt]s$/.test(file);
}

/** The raw socket the plugin passes: Elysia's, reduced to what is used here. */
export interface RawSocket {
  readonly id: string;
  send(data: string): unknown;
  close(code?: number, reason?: string): unknown;
}

interface Connection {
  readonly socket: Socket;
  readonly stops: Map<string, () => void>;
  window: number;
  count: number;
}

/**
 * The handlers the plugin gives Elysia's `ws()` for one route.
 *
 * @example
 * ```ts
 * const route = socketRoute(file, { allowOrigins: [], maxMessage: 65536, log: console.error });
 * ```
 */
export interface SocketRoute {
  /** Origin check and `upgrade` hook; throws `Forbidden` to refuse. */
  upgrade(info: SocketUpgrade): Promise<void>;
  open(raw: RawSocket, info: Omit<SocketUpgrade, "request">): Promise<void>;
  message(raw: RawSocket, text: unknown): Promise<void>;
  close(raw: RawSocket, code: number, reason: string): Promise<void>;
}

/**
 * Options of {@link socketRoute}.
 *
 * @example
 * ```ts
 * const options: SocketRouteOptions = { crossSite: crossSiteCheck({}, "all"), maxMessage: 65536, log: console.error };
 * ```
 */
export interface SocketRouteOptions {
  readonly crossSite: (request: Request) => Response | undefined;
  /** `realtime.maxMessage`, for routes without their own. */
  readonly maxMessage: number;
  readonly log: (error: unknown, id: string) => void;
}

const DEFAULT_RATE: SocketRateLimit = { messages: 60, per: 10 };

async function importSocket(file: string): Promise<SocketDefinition> {
  const module: unknown = await import(pathToFileURL(file).href);
  const value: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (!isDefinedSocket(value)) {
    throw new TypeError(`${file}: export default defineSocket({ ... }) from "whippet-lang/realtime".`);
  }
  return value.definition;
}

/**
 * The handlers of one `socket.ts` route. The module is imported on the first upgrade, as server routes are.
 *
 * @example
 * ```ts
 * const route = socketRoute("/repo/app/api/chat/socket.ts", options);
 * app.ws("/api/chat/socket", { beforeHandle: (c) => route.upgrade(...), open: (ws) => route.open(ws, ...) });
 * ```
 */
export function socketRoute(
  file: string | (() => Promise<SocketDefinition>),
  options: SocketRouteOptions,
): SocketRoute {
  let loading: Promise<SocketDefinition> | null = null;
  const load = (): Promise<SocketDefinition> => {
    if (loading === null) {
      loading = typeof file === "string" ? importSocket(file) : file();
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  };
  const connections = new Map<string, Connection>();

  const fail = (raw: RawSocket, error: unknown): void => {
    options.log(error, crypto.randomUUID());
    raw.close(1011, "Internal error.");
  };

  return {
    async upgrade(info) {
      if (options.crossSite(info.request) !== undefined) throw new Forbidden("Cross-site WebSocket refused.");
      const definition = await load();
      const allowed = await definition.upgrade?.(info);
      if (allowed === false) throw new Forbidden();
    },
    async open(raw, info) {
      const definition = await load();
      const stops = new Map<string, () => void>();
      const socket: Socket = {
        id: raw.id,
        ctx: info.ctx,
        params: info.params,
        send: (data) => void raw.send(JSON.stringify(data)),
        close: (code = 1000, reason = "") => void raw.close(code, reason),
        subscribe(topic) {
          if (!isTopic(topic)) {
            throw new TypeError(
              `socket.subscribe(${JSON.stringify(topic)}): a topic is 1 to 200 characters without spaces.`,
            );
          }
          if (stops.has(topic)) return;
          stops.set(
            topic,
            subscribeTopics([topic], (message) => {
              raw.send(JSON.stringify({ topic: message.topic, detail: message.detail }));
            }),
          );
        },
        unsubscribe(topic) {
          stops.get(topic)?.();
          stops.delete(topic);
        },
      };
      connections.set(raw.id, { socket, stops, window: Date.now(), count: 0 });
      try {
        await definition.open?.(socket);
      } catch (error) {
        fail(raw, error);
      }
    },
    async message(raw, text) {
      const connection = connections.get(raw.id);
      if (connection === undefined) return;
      const definition = await load();
      const max =
        definition.maxMessage === undefined
          ? options.maxMessage
          : parseSize(definition.maxMessage, "defineSocket maxMessage");
      if (typeof text !== "string") {
        raw.close(1003, "Send JSON text messages.");
        return;
      }
      if (Buffer.byteLength(text) > max) {
        raw.close(1009, "Message too large.");
        return;
      }
      const rate = definition.rateLimit ?? DEFAULT_RATE;
      if (rate !== false) {
        const window = parseDuration(rate.per, "defineSocket rateLimit.per") * 1000;
        const now = Date.now();
        if (now - connection.window >= window) {
          connection.window = now;
          connection.count = 0;
        }
        connection.count += 1;
        if (connection.count > rate.messages) {
          raw.close(1008, "Too many messages.");
          return;
        }
      }
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        raw.close(1007, "Invalid message.");
        return;
      }
      if (definition.body !== undefined && !matches(definition.body, data)) {
        raw.close(1007, "Invalid message.");
        return;
      }
      try {
        await definition.message?.(connection.socket, data);
      } catch (error) {
        if (isForbidden(error)) raw.close(1008, "Forbidden.");
        else fail(raw, error);
      }
    },
    async close(raw, code, reason) {
      const connection = connections.get(raw.id);
      if (connection === undefined) return;
      connections.delete(raw.id);
      for (const stop of connection.stops.values()) stop();
      try {
        await (await load()).close?.(connection.socket, code, reason);
      } catch (error) {
        options.log(error, crypto.randomUUID());
      }
    },
  };
}
