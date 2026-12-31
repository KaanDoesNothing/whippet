/**
 * WebSocket routes (decisions 0426 and 0427) through a real Bun server: origin, `upgrade`, typed messages, size
 * and rate limits, and `publish()` reaching subscribed sockets.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { defineSocket, isDefinedSocket, isSocketFile, socketRoute } from "../../src/realtime/socket";
import { crossSiteCheck } from "../../src/server/origin";
import { SECRET } from "./fixtures";

function context({ request }: { request: Request }): Context {
  const value = request.headers.get("x-user");
  // Tests read `who` through Reflect.
  return Object.assign(Object.create(null) as object, value === null ? {} : { who: value });
}

let server: { port: number; stop: () => Promise<void> };
const logged: unknown[] = [];

beforeAll(() => {
  const app = new Elysia()
    .use(
      whippet({
        secret: SECRET,
        context,
        production: true,
        root: join(import.meta.dir, "fixtures"),
        api: "api",
        onError: (error) => logged.push(error),
      }),
    )
    .listen(0);
  const port = app.server?.port ?? 0;
  server = {
    port,
    stop: async () => {
      await app.stop(true);
    },
  };
});
afterAll(() => server.stop());

/** Connects with the given headers; resolves with the socket and its messages, or the close code. */
function connect(headers: Record<string, string> = {}) {
  const messages: unknown[] = [];
  // Bun's WebSocket takes headers as an option; the DOM typing only knows protocols.
  const socket = new WebSocket(`ws://localhost:${String(server.port)}/api/chat/socket`, {
    headers,
  } as unknown as string[]);
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.addEventListener("close", (event) => {
      resolve({ code: event.code, reason: event.reason });
    });
  });
  const next = () =>
    new Promise<unknown>((resolve) => {
      socket.addEventListener(
        "message",
        (event) => {
          resolve(JSON.parse(String(event.data)));
        },
        { once: true },
      );
    });
  socket.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data))));
  const opened = new Promise<boolean>((resolve) => {
    socket.addEventListener(
      "open",
      () => {
        resolve(true);
      },
      { once: true },
    );
    socket.addEventListener(
      "error",
      () => {
        resolve(false);
      },
      { once: true },
    );
  });
  return { socket, messages, closed, next, opened };
}

describe("upgrade", () => {
  test("a same-origin browser connects, subscribes and hears publishes from another socket", async () => {
    const origin = `http://localhost:${String(server.port)}`;
    const a = connect({ origin, "x-user": "ada" });
    const hello = a.next();
    expect(await a.opened).toBe(true);
    expect(await hello).toEqual({ hello: "ada" });
    const b = connect({ origin, "x-user": "bob" });
    expect(await b.opened).toBe(true);
    await b.next();
    const heard = a.next();
    b.socket.send(JSON.stringify({ text: "hi" }));
    expect(await heard).toEqual({ topic: "chat", detail: { from: "someone", text: "hi" } });
    a.socket.send(JSON.stringify({ text: "leave" }));
    expect(await a.next()).toEqual({ left: true });
    a.socket.close();
    b.socket.close();
  });

  test("a cross-site origin is refused before the upgrade", async () => {
    const response = await fetch(`http://localhost:${String(server.port)}/api/chat/socket`, {
      headers: {
        upgrade: "websocket",
        connection: "Upgrade",
        "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        "sec-websocket-version": "13",
        origin: "https://evil.example",
      },
    });
    expect(response.status).toBe(403);
    const browser = connect({ origin: "https://evil.example" });
    expect(await browser.opened).toBe(false);
    const fetchMeta = connect({ "sec-fetch-site": "cross-site" });
    expect(await fetchMeta.opened).toBe(false);
  });

  test("upgrade refuses by throwing or returning false", async () => {
    expect(await connect({ "x-user": "banned" }).opened).toBe(false);
    expect(await connect({ "x-user": "closed" }).opened).toBe(false);
  });
});

describe("messages", () => {
  test("a message that does not match the schema closes with 1007", async () => {
    const c = connect();
    await c.opened;
    c.socket.send(JSON.stringify({ text: "" }));
    expect((await c.closed).code).toBe(1007);
    const d = connect();
    await d.opened;
    d.socket.send("not json");
    expect((await d.closed).code).toBe(1007);
  });

  test("a message over maxMessage closes with 1009", async () => {
    const c = connect();
    await c.opened;
    c.socket.send(JSON.stringify({ text: "x".repeat(300) }));
    expect((await c.closed).code).toBe(1009);
  });

  test("too many messages close with 1008", async () => {
    const c = connect();
    await c.opened;
    for (let index = 0; index < 7; index++) c.socket.send(JSON.stringify({ text: "leave" }));
    expect((await c.closed).code).toBe(1008);
  });

  test("a failing handler closes with 1011 and is logged without details to the client", async () => {
    const c = connect();
    await c.opened;
    c.socket.send(JSON.stringify({ text: "boom" }));
    const { code, reason } = await c.closed;
    expect(code).toBe(1011);
    expect(reason).toBe("Internal error.");
    expect(logged.some((error) => error instanceof Error && error.message === "handler failed")).toBe(true);
  });
});

describe("helpers", () => {
  test("isSocketFile, defineSocket and a module without one", async () => {
    expect(isSocketFile("/a/api/chat/socket.ts")).toBe(true);
    expect(isSocketFile(["C:", "a", "api", "socket.js"].join(String.fromCharCode(92)))).toBe(true);
    expect(isSocketFile("/a/api/websocket.ts")).toBe(false);
    expect(isDefinedSocket(defineSocket({}))).toBe(true);
    expect(isDefinedSocket({})).toBe(false);
    const route = socketRoute(join(import.meta.dir, "fixtures.ts"), {
      crossSite: crossSiteCheck({}, "all"),
      maxMessage: 1024,
      log: () => undefined,
    });
    const request = new Request("http://localhost/api/x/socket");
    // `ctx` is not read before the module is found to be wrong.
    const ctx = {} as Parameters<typeof route.upgrade>[0]["ctx"];
    await expect(route.upgrade({ request, ctx, params: {} })).rejects.toThrow("export default defineSocket");
  });
});
