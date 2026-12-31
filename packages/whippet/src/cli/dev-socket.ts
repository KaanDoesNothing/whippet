/**
 * WebSockets through `whippet dev` (decision 0428): the dev server accepts the browser's upgrade itself and opens
 * a second socket to the app with the browser's headers (`Host`, `Origin`, cookies, `Sec-Fetch-*`), so the app's
 * origin and session checks see the same request as in production. Messages are relayed both ways; closing one
 * side closes the other. Messages the browser sends before the app's socket is open wait in order.
 */
import type { ServerWebSocket, WebSocketHandler } from "bun";

/**
 * What the dev server keeps per proxied socket: where to connect and the headers to send.
 *
 * @example
 * ```ts
 * const data: ProxiedSocket = { target: "ws://127.0.0.1:4100/api/chat/socket", headers: {}, protocols: [] };
 * ```
 */
export interface ProxiedSocket {
  readonly target: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly protocols: readonly string[];
}

/** Headers that belong to one hop of the handshake; the app's socket makes its own. */
const HOP_HEADERS = new Set([
  "connection",
  "upgrade",
  "sec-websocket-key",
  "sec-websocket-version",
  "sec-websocket-extensions",
  "sec-websocket-protocol",
  "accept-encoding",
  "content-length",
]);

/**
 * Whether a request asks to become a WebSocket.
 *
 * @example
 * ```ts
 * isWebSocketUpgrade(new Request("http://x/", { headers: { upgrade: "websocket" } })); // true
 * ```
 */
export function isWebSocketUpgrade(request: Request): boolean {
  return request.method === "GET" && (request.headers.get("upgrade") ?? "").toLowerCase() === "websocket";
}

/**
 * The headers and subprotocols to open the app's socket with: the browser's, without the hop-by-hop ones.
 *
 * @example
 * ```ts
 * upstreamHeaders(request); // { headers: { host: "localhost:3000", origin: "http://localhost:3000" }, protocols: [] }
 * ```
 */
export function upstreamHeaders(request: Request): Pick<ProxiedSocket, "headers" | "protocols"> {
  const headers: Record<string, string> = {};
  for (const [name, value] of request.headers) if (!HOP_HEADERS.has(name)) headers[name] = value;
  const protocols = (request.headers.get("sec-websocket-protocol") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  return { headers, protocols };
}

/** Close codes a client may send; others (1005, 1006, 1015) only describe what happened. */
const sendable = (code: number): number => (code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000);

/**
 * The dev server's `websocket` handlers and a way to close every bridged socket.
 *
 * @example
 * ```ts
 * const bridge = socketBridge();
 * Bun.serve<ProxiedSocket>({ websocket: bridge.handlers, fetch: (request, srv) => ... });
 * ```
 */
export function socketBridge(): {
  readonly handlers: WebSocketHandler<ProxiedSocket>;
  readonly closeAll: () => void;
} {
  const upstreams = new Map<ServerWebSocket<ProxiedSocket>, WebSocket>();
  const waiting = new Map<ServerWebSocket<ProxiedSocket>, (string | Uint8Array<ArrayBuffer>)[]>();
  // The app may answer with any close code, including ones (1008, 1009, 1011) only a server may send.
  const closeBrowser = (browser: ServerWebSocket<ProxiedSocket>, code: number, reason: string) => {
    if (browser.readyState === 1) browser.close(code === 1005 || code === 1006 ? 1011 : code, reason);
  };
  return {
    handlers: {
      open(browser) {
        const { target, headers, protocols } = browser.data;
        // Bun's WebSocket takes headers as a second-argument option; the browser's own WebSocket cannot.
        const app = new WebSocket(target, { headers, protocols: [...protocols] } as unknown as string[]);
        app.binaryType = "arraybuffer";
        upstreams.set(browser, app);
        waiting.set(browser, []);
        app.addEventListener("open", () => {
          for (const message of waiting.get(browser) ?? []) app.send(message);
          waiting.delete(browser);
        });
        app.addEventListener("message", (event) => {
          const data: unknown = event.data;
          if (typeof data === "string") browser.send(data);
          else if (data instanceof ArrayBuffer) browser.send(new Uint8Array(data));
        });
        app.addEventListener("close", (event) => {
          upstreams.delete(browser);
          closeBrowser(browser, event.code, event.reason);
        });
        app.addEventListener("error", () => {
          closeBrowser(browser, 1011, "The app's WebSocket failed.");
        });
      },
      message(browser, message) {
        const app = upstreams.get(browser);
        const queue = waiting.get(browser);
        // A copy, typed as the browser API wants it: Bun hands binary messages over as a Buffer.
        const data = typeof message === "string" ? message : new Uint8Array(message);
        if (queue !== undefined) queue.push(data);
        else if (app?.readyState === WebSocket.OPEN) app.send(data);
      },
      close(browser, code, reason) {
        const app = upstreams.get(browser);
        upstreams.delete(browser);
        waiting.delete(browser);
        if (app !== undefined && app.readyState <= WebSocket.OPEN) app.close(sendable(code), reason);
      },
    },
    closeAll() {
      for (const app of upstreams.values()) app.close(1001, "The dev server stopped.");
      upstreams.clear();
    },
  };
}
