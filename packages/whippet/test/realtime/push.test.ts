import { beforeEach, describe, expect, test } from "bun:test";
import { encodeListenToken } from "../../src/realtime/token";
import { hmacKeys } from "../../src/server/keys";
import { publish } from "../../src/realtime/hub";
import { firstRender, payloadOf, postJson, pushApp, readUntil, SECRET, store } from "./fixtures";

beforeEach(() => {
  store.orders = [];
  store.loads = 0;
});

interface Answer {
  html?: string;
  snapshot?: string;
  listen?: string | null;
  error?: string;
  reload?: boolean;
}

async function answer(response: Response): Promise<Answer> {
  // Response.json is typed `unknown`; the endpoints answer with this shape.
  return (await response.json()) as Answer;
}

/** Opens a push stream for `tokens`, aborted at the end of the test by the returned controller. */
async function open(
  app: ReturnType<typeof pushApp>,
  tokens: unknown[],
  headers: Record<string, string> = {},
  last?: string,
) {
  const controller = new AbortController();
  const response = await postJson(
    app,
    "/_whippet/events",
    last === undefined ? { tokens } : { tokens, last },
    headers,
    controller.signal,
  );
  return { response, controller };
}

describe("the first render of a listening component", () => {
  test("carries a signed listen token with the server's topics, and the page links the push script", async () => {
    const app = pushApp();
    const { html, listen } = await firstRender(app, "ada");
    expect(listen).not.toBeNull();
    const payload = payloadOf(listen ?? "");
    expect(payload.k).toEqual(["orders", "orders:ada"]);
    expect(payload.u).toBe("ada");
    expect(payload.c).toBe("test/realtime/Orders");
    expect(html).toMatch(/<script type="module" src="\/_whippet\/push\/[0-9a-f]{16}\.js"><\/script>/);
  });

  test("a page without a listening component does not get the push script", async () => {
    const { html, listen } = await firstRender(pushApp(), undefined, "/plain");
    expect(listen).toBeNull();
    expect(html).not.toContain("/_whippet/push/");
  });

  test("the push script is served, content-hashed and immutable", async () => {
    const app = pushApp();
    const { html } = await firstRender(app);
    const src = /src="(\/_whippet\/push\/[^"]+)"/.exec(html)?.[1] ?? "";
    const response = await app.handle(new Request(`http://localhost${src}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("immutable");
    expect(await response.text()).toContain("/events");
  });

  test("realtime: false leaves out the stream and the script", async () => {
    const app = pushApp({ realtime: false });
    const { html, listen } = await firstRender(app);
    expect(listen).not.toBeNull();
    expect(html).not.toContain("/_whippet/push/");
    const response = await postJson(app, "/_whippet/events", { tokens: [listen] });
    expect(response.status).toBe(404);
  });
});

describe("a refresh", () => {
  test("re-runs the loads and renders with the current snapshot, renewing the token", async () => {
    const app = pushApp();
    const { snapshot } = await firstRender(app, "ada");
    store.orders = ["#1"];
    const response = await postJson(app, "/_whippet", { snapshot, bindings: {}, refresh: true }, { "x-user": "ada" });
    expect(response.status).toBe(200);
    const result = await answer(response);
    expect(result.html).toBe("<ul><li>#1</li></ul>");
    expect(typeof result.listen).toBe("string");
    expect(payloadOf(result.listen ?? "").k).toEqual(["orders", "orders:ada"]);
  });

  test("runs the guard again: a visitor who lost access gets 403", async () => {
    const app = pushApp({ identity: () => "same" });
    const { snapshot } = await firstRender(app, "ada");
    const response = await postJson(
      app,
      "/_whippet",
      { snapshot, bindings: {}, refresh: true },
      { "x-user": "banned" },
    );
    expect(response.status).toBe(403);
  });

  test("checks the identity of the snapshot", async () => {
    const app = pushApp();
    const { snapshot } = await firstRender(app, "ada");
    const response = await postJson(app, "/_whippet", { snapshot, bindings: {}, refresh: true }, { "x-user": "eve" });
    expect(response.status).toBe(403);
  });

  test("is refused for a component without a listen line", async () => {
    const app = pushApp();
    const { snapshot } = await firstRender(app, undefined, "/plain");
    const response = await postJson(app, "/_whippet", { snapshot, bindings: {}, refresh: true });
    expect(response.status).toBe(400);
    expect((await answer(response)).error).toContain("no `listen` or `refresh` line");
  });

  test("calls the rate limit hook with an empty action name", async () => {
    const seen: string[] = [];
    const app = pushApp({
      live: {
        rateLimit: ({ action }) => {
          seen.push(action);
          return false;
        },
      },
    });
    const { snapshot } = await firstRender(app);
    const response = await postJson(app, "/_whippet", { snapshot, bindings: {}, refresh: true });
    expect(response.status).toBe(429);
    expect(seen).toEqual([""]);
  });
});

describe("the push stream", () => {
  test("streams a refresh naming the components whose topic was published, with the detail", async () => {
    const app = pushApp();
    const { listen } = await firstRender(app, "ada");
    const { response, controller } = await open(app, [listen], { "x-user": "ada" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("cache-control")).toContain("no-transform");
    const opened = readUntil(response, (text) => text.includes("event: refresh"));
    await Bun.sleep(20);
    await publish("orders:ada", { id: 1 });
    await publish("orders:bob", { id: 2 });
    const text = await opened;
    controller.abort();
    expect(text).toContain("retry: 2000\n");
    expect(text).toContain("event: open\n");
    const data = /event: refresh\ndata: (.+)\n/.exec(text)?.[1] ?? "{}";
    expect(JSON.parse(data)).toEqual({ r: [0], e: [{ topic: "orders:ada", detail: { id: 1 }, r: [0] }] });
    expect(text).not.toContain("orders:bob");
  });

  test("coalesces a burst into few events", async () => {
    const app = pushApp();
    const { listen } = await firstRender(app, "ada");
    const { response, controller } = await open(app, [listen], { "x-user": "ada" });
    const reading = readUntil(response, () => false, 400);
    await Bun.sleep(20);
    for (let index = 0; index < 50; index++) await publish("orders");
    const text = await reading;
    controller.abort();
    const events = text.split("event: refresh").length - 1;
    expect(events).toBeGreaterThanOrEqual(1);
    expect(events).toBeLessThanOrEqual(2);
  });

  test("replays what was missed since Last-Event-ID", async () => {
    const app = pushApp();
    const { listen } = await firstRender(app, "ada");
    const first = await open(app, [listen], { "x-user": "ada" });
    const text = await readUntil(first.response, (t) => t.includes("event: open"));
    first.controller.abort();
    const last = /id: (\S+)\nevent: open/.exec(text)?.[1] ?? "";
    await publish("orders", { missed: true });
    const again = await open(app, [listen], { "x-user": "ada", "last-event-id": last });
    const replay = await readUntil(again.response, (t) => t.includes("event: refresh"));
    again.controller.abort();
    expect(replay).toContain('"missed":true');
  });

  test("starts from the render when no id is sent, and refreshes everything for an unknown id", async () => {
    const app = pushApp();
    const { listen } = await firstRender(app, "ada");
    await publish("orders", { between: true });
    const fromRender = await open(app, [listen], { "x-user": "ada" });
    expect(await readUntil(fromRender.response, (t) => t.includes("event: refresh"))).toContain('"between":true');
    fromRender.controller.abort();
    const unknown = await open(app, [listen], { "x-user": "ada" }, "elsewhere-3");
    expect(await readUntil(unknown.response, (t) => t.includes("event: refresh"))).toContain('"r":[0]');
    unknown.controller.abort();
  });

  test("refuses a forged token with 400", async () => {
    const app = pushApp();
    const { listen } = await firstRender(app, "ada");
    const [payload = ""] = (listen ?? "").split(".");
    const forged = Buffer.from(JSON.stringify({ ...payloadOf(listen ?? ""), k: ["admin"] })).toString("base64url");
    expect(
      (await postJson(app, "/_whippet/events", { tokens: [`${forged}.${payload.slice(0, 10)}`] }, { "x-user": "ada" }))
        .status,
    ).toBe(400);
    const otherKey = await encodeListenToken(await hmacKeys("x".repeat(32), "snapshot"), {
      c: "test/realtime/Orders",
      k: ["admin"],
      u: "ada",
      b: "b",
      x: Math.floor(Date.now() / 1000) + 60,
    });
    expect((await postJson(app, "/_whippet/events", { tokens: [otherKey] }, { "x-user": "ada" })).status).toBe(400);
  });

  test("a snapshot is not a listen token", async () => {
    const app = pushApp();
    const { snapshot } = await firstRender(app, "ada");
    expect((await postJson(app, "/_whippet/events", { tokens: [snapshot] }, { "x-user": "ada" })).status).toBe(400);
  });

  test("refuses another identity's token with 403", async () => {
    const app = pushApp();
    const { listen } = await firstRender(app, "ada");
    expect((await postJson(app, "/_whippet/events", { tokens: [listen] }, { "x-user": "eve" })).status).toBe(403);
  });

  test("answers 409 reload for an expired token or another build", async () => {
    const app = pushApp({ live: { buildId: "build-1" } });
    const keys = await hmacKeys(SECRET, "snapshot");
    const base = { c: "test/realtime/Orders", k: ["orders"], u: "guest" };
    const expired = await encodeListenToken(keys, { ...base, b: "build-1", x: 1 });
    const other = await encodeListenToken(keys, { ...base, b: "build-0", x: Math.floor(Date.now() / 1000) + 60 });
    for (const token of [expired, other]) {
      const response = await postJson(app, "/_whippet/events", { tokens: [token] });
      expect(response.status).toBe(409);
      expect(await answer(response)).toEqual({ reload: true });
    }
  });

  test("refuses cross-site requests, bad bodies and too many tokens", async () => {
    const app = pushApp({ crossSite: false });
    const { listen } = await firstRender(app);
    expect(
      (await postJson(app, "/_whippet/events", { tokens: [listen] }, { "sec-fetch-site": "cross-site" })).status,
    ).toBe(403);
    expect((await postJson(app, "/_whippet/events", { tokens: [] })).status).toBe(400);
    expect((await postJson(app, "/_whippet/events", { tokens: Array.from({ length: 33 }, () => listen) })).status).toBe(
      400,
    );
    expect(
      (await postJson(app, "/_whippet/events", { tokens: [listen] }, { "content-type": "text/plain" })).status,
    ).toBe(400);
    const big = await postJson(app, "/_whippet/events", { tokens: [listen], pad: "x".repeat(70_000) });
    expect(big.status).toBe(413);
  });

  test("answers 503 beyond maxConnections", async () => {
    const app = pushApp({ realtime: { maxConnections: 1 } });
    const { listen } = await firstRender(app);
    const first = await open(app, [listen]);
    await readUntil(first.response, (t) => t.includes("event: open"));
    const second = await postJson(app, "/_whippet/events", { tokens: [listen] });
    expect(second.status).toBe(503);
    first.controller.abort();
  });
});
