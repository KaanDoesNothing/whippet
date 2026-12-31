import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Elysia, status } from "elysia";
import type { WhippetOptions } from "../../src/elysia";
import { redirect, type Context, type ResolvedContext } from "../../src/index";
import { liveConfig } from "../../src/live/config";
import { handleAction } from "../../src/live/endpoint";
import { encodeSnapshot } from "../../src/live/snapshot";
import { Forbidden } from "../../src/server/forbidden";
import { hmacKeys } from "../../src/server/keys";
import { calls, firstSnapshot, liveApp, OLD_SECRET, post, readSnapshot, SECRET } from "./fixtures";

beforeEach(() => {
  calls.guard = 0;
  calls.init = 0;
  calls.actions = [];
});

interface ActionResponse {
  html?: string;
  snapshot?: string;
  events?: { name: string; detail: unknown }[];
  errors?: Record<string, string>;
  redirect?: string;
  reload?: boolean;
  error?: string;
  id?: string;
}

async function body(response: Response): Promise<ActionResponse> {
  // Response.json is typed `unknown`; the endpoint always answers with this shape.
  return (await response.json()) as ActionResponse;
}

describe("a successful action", () => {
  test("applies bindings, runs the action and loads, and returns HTML, events, errors and a new snapshot", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, bindings: { draft: "Buy milk" }, action: "add", args: [] });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = await body(response);
    expect(result.html).toBe('<input value=""><ul><li>Buy milk</li></ul><p class="error"></p><b>1</b>');
    expect(result.events).toEqual([{ name: "added", detail: { title: "Buy milk" } }]);
    expect(result.errors).toEqual({});
    const next = readSnapshot(result.snapshot ?? "");
    const first = readSnapshot(snapshot);
    expect(next.s).toEqual({
      draft: "",
      form: { name: "Todos", address: { city: "" } },
      page: 1,
      items: ["Buy milk"],
    });
    expect(next.i).toBe(first.i);
    expect(next.c).toBe("test/live/Todos");
    expect(next.p).toEqual({ title: "Todos" });
  });

  test("the new snapshot is accepted by the next action", async () => {
    const app = liveApp();
    let snapshot = await firstSnapshot(app);
    for (const draft of ["a", "b"]) {
      const result = await body(await post(app, { snapshot, bindings: { draft }, action: "add", args: [] }));
      snapshot = result.snapshot ?? "";
    }
    expect(readSnapshot(snapshot).s).toMatchObject({ items: ["a", "b"] });
  });

  test("checked arguments reach the action", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const result = await body(await post(app, { snapshot, action: "rename", args: ["ada", true] }));
    expect(readSnapshot(result.snapshot ?? "").s).toMatchObject({ draft: "ADA" });
  });

  test("args default to none", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    expect((await post(app, { snapshot, bindings: { draft: "x" }, action: "add" })).status).toBe(200);
  });

  test("a custom path receives actions", async () => {
    const app = liveApp({ path: "/live" });
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, bindings: { draft: "x" }, action: "add" }, { path: "/live" });
    expect(response.status).toBe(200);
    expect((await post(app, { snapshot, action: "add" })).status).toBe(404);
  });

  test("dotted bindings into object schemas are applied and validated", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, {
      snapshot,
      bindings: { "form.name": "Ada", "form.address.city": "London" },
      action: "rename",
      args: ["x", false],
    });
    expect(response.status).toBe(200);
    expect(readSnapshot((await body(response)).snapshot ?? "").s).toMatchObject({
      form: { name: "Ada", address: { city: "London" } },
    });
  });

  test("concurrent requests with one snapshot are handled independently", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const results = await Promise.all(
      ["a", "b", "c"].map(async (draft) =>
        body(await post(app, { snapshot, bindings: { draft }, action: "add", args: [] })),
      ),
    );
    expect(results.map((result) => readSnapshot(result.snapshot ?? "").s)).toEqual(
      ["a", "b", "c"].map((item) => ({
        draft: "",
        form: { name: "Todos", address: { city: "" } },
        page: 1,
        items: [item],
      })),
    );
  });
});

describe("fail, dispatch and redirect", () => {
  test("errors from fail show in the render, first value per key, until the next action", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const failed = await body(await post(app, { snapshot, action: "add", args: [] }));
    expect(failed.errors).toEqual({ draft: "Enter a task.", other: "Also shown." });
    expect(failed.html).toContain('<p class="error">Enter a task.</p>');
    expect(failed.events).toEqual([]);
    const next = await body(
      await post(app, { snapshot: failed.snapshot, bindings: { draft: "x" }, action: "add", args: [] }),
    );
    expect(next.errors).toEqual({});
    expect(next.html).toContain('<p class="error"></p>');
  });

  test("a Failure returned without env.fail counts too", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const result = await body(await post(app, { snapshot, action: "failByValue", args: [] }));
    expect(result.errors).toEqual({ draft: "Returned without env.fail." });
  });

  test("redirect() in an action becomes an instruction to the browser", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, action: "leave", args: [] });
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({ redirect: "/login" });
  });

  test("Forbidden from an action is a 403", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, action: "forbid", args: [] });
    expect(response.status).toBe(403);
    expect((await body(response)).error).toBe("Only admins.");
  });
});

describe("errors", () => {
  test("in development, an error's message is returned", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, action: "boom", args: [] });
    expect(response.status).toBe(500);
    expect((await body(response)).error).toBe("database password is hunter2");
  });

  test("in production, errors return a generic message and an id; details go to the log", async () => {
    const logged: [unknown, string][] = [];
    const app = liveApp({ production: true, onError: (error, id) => logged.push([error, id]) });
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, action: "boom", args: [] });
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("hunter2");
    // Response text of the endpoint is always this JSON shape.
    const result = JSON.parse(text) as ActionResponse;
    expect(result.error).toBe("Something went wrong.");
    expect(result.id).toMatch(/^[\da-f-]{36}$/);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.[1]).toBe(result.id ?? "");
    expect(String(logged[0]?.[0])).toContain("hunter2");
  });

  test("in production, a DOMException is a server error like any other: generic message, id, log", async () => {
    const logged: [unknown, string][] = [];
    const app = liveApp({ production: true, onError: (error, id) => logged.push([error, id]) });
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, action: "timeout", args: [] });
    expect(response.status).toBe(500);
    const result = await body(response);
    expect(result.error).toBe("Something went wrong.");
    expect(JSON.stringify(result)).not.toContain("hunter2");
    expect(logged).toHaveLength(1);
    expect(logged[0]?.[0]).toBeInstanceOf(DOMException);
    expect(logged[0]?.[1]).toBe(result.id ?? "");
  });

  test("in production, a DOMException from the rate limit hook is logged with an id and kept from the visitor", async () => {
    const logged: [unknown, string][] = [];
    const app = liveApp({
      production: true,
      onError: (error, id) => logged.push([error, id]),
      live: {
        rateLimit: () => {
          throw new DOMException("The limiter for hunter2 timed out.", "TimeoutError");
        },
      },
    });
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, action: "add", args: [] });
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("hunter2");
    expect(logged).toHaveLength(1);
    expect(text).toContain(logged[0]?.[1] ?? "none");
  });

  test("in production, refusals are generic too, with an id in the log", async () => {
    const logged: string[] = [];
    const app = liveApp({ production: true, onError: (_error, id) => logged.push(id) });
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, bindings: { page: 9 }, action: "add" });
    expect(response.status).toBe(400);
    const result = await body(response);
    expect(result.error).toBe("Bad request.");
    expect(logged).toEqual([result.id ?? ""]);
  });

  test("state that is not JSON, or breaks its schema, is a server error, not a signed snapshot", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const date = await post(app, { snapshot, action: "badState", args: [] });
    expect(date.status).toBe(500);
    expect((await body(date)).error).toContain("Todos state.page is a Date");
    const schema = await post(app, { snapshot, action: "breakSchema", args: [] });
    expect(schema.status).toBe(500);
    expect((await body(schema)).error).toContain('Todos state "draft" is 42');
  });
});

describe("security: snapshots", () => {
  test("a tampered payload is refused", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const [payload = "", tag = ""] = snapshot.split(".");
    const data = readSnapshot(snapshot);
    const forged = Buffer.from(JSON.stringify({ ...data, s: { ...(data.s as object), page: 99 } })).toString(
      "base64url",
    );
    for (const bad of [
      `${forged}.${tag}`,
      `${payload}.${tag.slice(1)}A`,
      `${payload}x.${tag}`,
      payload,
      "",
      `.${tag}`,
    ]) {
      const response = await post(app, { snapshot: bad, bindings: { draft: "x" }, action: "add", args: [] });
      expect(response.status).toBe(400);
      expect((await body(response)).error).toBe("Invalid snapshot signature.");
    }
    for (const bad of [null, 42, { snapshot }, undefined]) {
      expect((await post(app, { snapshot: bad, action: "add" })).status).toBe(400);
    }
    expect(calls.actions).toEqual([]);
  });

  test("a snapshot signed with another key is refused", async () => {
    const other = liveApp({ secret: OLD_SECRET, live: { buildId: "same" } });
    const app = liveApp({ live: { buildId: "same" } });
    const snapshot = await firstSnapshot(other);
    expect((await post(app, { snapshot, bindings: { draft: "x" }, action: "add" })).status).toBe(400);
  });

  test("after a rotation, snapshots signed with the old key are accepted and new ones use the new key", async () => {
    const before = liveApp({ secret: OLD_SECRET, live: { buildId: "same" } });
    const after = liveApp({ secret: [SECRET, OLD_SECRET], live: { buildId: "same" } });
    const newOnly = liveApp({ secret: SECRET, live: { buildId: "same" } });
    const snapshot = await firstSnapshot(before);
    const response = await post(after, { snapshot, bindings: { draft: "x" }, action: "add" });
    expect(response.status).toBe(200);
    const next = (await body(response)).snapshot;
    expect((await post(newOnly, { snapshot: next, bindings: { draft: "y" }, action: "add" })).status).toBe(200);
  });

  test("an expired snapshot asks the page to reload", async () => {
    const app = liveApp({ live: { expiry: 60 } });
    const snapshot = await firstSnapshot(app);
    const now = Date.now();
    const clock = spyOn(Date, "now").mockReturnValue(now + 61_000);
    try {
      const response = await post(app, { snapshot, bindings: { draft: "x" }, action: "add" });
      expect(response.status).toBe(409);
      expect(await body(response)).toEqual({ reload: true });
    } finally {
      clock.mockRestore();
    }
    expect(calls.actions).toEqual([]);
  });

  test("a snapshot from another build gets 409 and a reload", async () => {
    const old = liveApp({ live: { buildId: "build-1" } });
    const current = liveApp({ live: { buildId: "build-2" } });
    const snapshot = await firstSnapshot(old);
    const response = await post(current, { snapshot, bindings: { draft: "x" }, action: "add" });
    expect(response.status).toBe(409);
    expect(await body(response)).toEqual({ reload: true });
  });

  test("a validly signed snapshot of an unknown component asks for a reload", async () => {
    const app = liveApp({ live: { buildId: "b" } });
    const t = Math.floor(Date.now() / 1000);
    const snapshot = await encodeSnapshot(await hmacKeys(SECRET, "snapshot"), {
      c: "test/live/Removed",
      i: "x",
      b: "b",
      p: {},
      s: {},
      u: "guest",
      t,
      x: t + 60,
    });
    expect((await post(app, { snapshot, action: "add" })).status).toBe(409);
  });

  test("a snapshot rendered for another identity is refused", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app, "ada");
    const response = await post(app, { snapshot, action: "add" }, { headers: { "x-user": "bob" } });
    expect(response.status).toBe(403);
    expect((await body(response)).error).toBe("The snapshot belongs to another user or session.");
    const own = await post(
      app,
      { snapshot, bindings: { draft: "x" }, action: "add" },
      { headers: { "x-user": "ada" } },
    );
    expect(own.status).toBe(200);
  });

  test("losing the session takes effect on the next action", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app, "ada");
    const signedOut = await post(app, { snapshot, bindings: { draft: "x" }, action: "add" });
    expect(signedOut.status).toBe(403);
    expect(calls.actions).toEqual([]);
  });

  test("a valid snapshot can be replayed until it expires (documented: actions must check current data)", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const first = await post(app, { snapshot, bindings: { draft: "x" }, action: "add" });
    const replay = await post(app, { snapshot, bindings: { draft: "x" }, action: "add" });
    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(calls.actions).toEqual(["add", "add"]);
  });

  test("snapshots are signed, not encrypted: anyone can read the state", async () => {
    const snapshot = await firstSnapshot(liveApp(), "ada");
    expect(readSnapshot(snapshot)).toMatchObject({ u: "ada", p: { title: "Todos" }, s: { draft: "" } });
  });
});

describe("security: requests", () => {
  test.each([
    [{ "sec-fetch-site": "cross-site" }],
    [{ "sec-fetch-site": "same-site" }],
    [{ "sec-fetch-site": "", origin: "https://evil.example" }],
  ])("cross-site requests are refused (%p)", async (headers) => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, bindings: { draft: "x" }, action: "add" }, { headers });
    expect(response.status).toBe(403);
    expect(calls.actions).toEqual([]);
  });

  test("a request with only a foreign Origin is refused", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await app.handle(
      new Request("http://localhost/_whippet", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ snapshot, action: "add" }),
      }),
    );
    expect(response.status).toBe(403);
  });

  test("the endpoint checks the origin even when the app turns crossSite off, and ignores skip", async () => {
    const off = liveApp({ crossSite: false });
    const snapshot = await firstSnapshot(off);
    const refused = await post(off, { snapshot, action: "add" }, { headers: { "sec-fetch-site": "cross-site" } });
    expect(refused.status).toBe(403);
    expect((await body(refused)).error).toBe("Cross-site request refused.");
    const skipping = liveApp({ crossSite: { skip: () => true } });
    const skipped = await post(
      skipping,
      { snapshot: await firstSnapshot(skipping), action: "add" },
      { headers: { "sec-fetch-site": "cross-site" } },
    );
    expect(skipped.status).toBe(403);
  });

  test("allowOrigins applies to the endpoint", async () => {
    const app = liveApp({ crossSite: { allowOrigins: ["https://admin.example.com"] } });
    const snapshot = await firstSnapshot(app);
    const response = await post(
      app,
      { snapshot, bindings: { draft: "x" }, action: "add" },
      { headers: { origin: "https://admin.example.com", "sec-fetch-site": "same-site" } },
    );
    expect(response.status).toBe(200);
  });

  test("an oversized body is refused with 413, by Content-Length or by the bytes received", async () => {
    const app = liveApp({ live: { maxBody: 2048 } });
    const snapshot = await firstSnapshot(app);
    const big = JSON.stringify({ snapshot, bindings: { draft: "x".repeat(4000) }, action: "add" });
    expect((await post(app, null, { raw: big })).status).toBe(413);
    const chunks = [new TextEncoder().encode(big.slice(0, 1500)), new TextEncoder().encode(big.slice(1500))];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    });
    const chunked = await app.handle(
      new Request("http://localhost/_whippet", {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: stream,
      }),
    );
    expect(chunked.status).toBe(413);
    expect(calls.actions).toEqual([]);
  });

  test("bodies that are not a JSON object sent as JSON are refused", async () => {
    const app = liveApp();
    expect((await post(app, null, { raw: "{" })).status).toBe(400);
    expect((await post(app, null, { raw: "[]" })).status).toBe(400);
    expect((await post(app, null, { raw: "" })).status).toBe(400);
    expect((await post(app, { action: "add" }, { headers: { "content-type": "text/plain" } })).status).toBe(400);
    const latin1 = await app.handle(
      new Request("http://localhost/_whippet", {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: new Uint8Array([0x7b, 0xff, 0x7d]),
      }),
    );
    expect(latin1.status).toBe(400);
    expect((await body(latin1)).error).toBe("The request body is not UTF-8.");
  });

  test.each([
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "valueOf",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toLocaleString",
    "__defineGetter__",
    "__lookupSetter__",
    "prototype",
    "undeclared",
    "",
    "add.call",
    "add()",
  ])("only declared actions are callable: %p is refused", async (action) => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, bindings: { draft: "x" }, action, args: [] });
    expect(response.status).toBe(400);
    expect(calls.actions).toEqual([]);
  });

  test("an action name that is not a string is refused", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    for (const action of [null, 1, ["add"], { name: "add" }]) {
      expect((await post(app, { snapshot, action })).status).toBe(400);
    }
    expect((await post(app, { snapshot })).status).toBe(400);
  });

  test.each([
    ["remove", ["1"]],
    ["remove", []],
    ["remove", [1, 2]],
    ["remove", [-1]],
    ["remove", [null]],
    ["remove", "1"],
    ["remove", { 0: 1, length: 1 }],
    ["rename", ["x".repeat(11), true]],
    ["rename", ["ada", "true"]],
    ["add", [1]],
  ])("arguments must match the parameter schemas: %p %p", async (action, args) => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, action, args });
    expect(response.status).toBe(422);
    expect(calls.actions).toEqual([]);
    expect(calls.guard).toBe(1); // The first render only: refused requests never reach the guard.
  });

  test.each([
    [{ page: 2 }, 400],
    [{ items: ["forged"] }, 400],
    [{ undeclared: 1 }, 400],
    [{ "__proto__.polluted": 1 }, 400],
    [{ "form.__proto__.polluted": 1 }, 400],
    [{ "form.constructor.prototype.polluted": 1 }, 400],
    [{ "draft.length": 1 }, 400],
    [{ "form.missing": "x" }, 400],
    [{ "form.address.city.x": "x" }, 400],
    [{ "form..name": "x" }, 400],
    [{ "form.name": 1 }, 422],
    [{ draft: "x".repeat(21) }, 422],
    [{ draft: 1 }, 422],
    // The template binds `form.name` and `form.address.city`, never `form` or `form.address` (decision 0320).
    [{ form: { name: "x", address: { city: "y" }, admin: true } }, 400],
    [{ form: { name: "x", address: { city: "y" } } }, 400],
    [{ "form.address": { city: "y" } }, 400],
  ])("bindings only reach schema-backed state, by declared paths: %p", async (bindings, status) => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const response = await post(app, { snapshot, bindings, action: "add", args: [] });
    expect(response.status).toBe(status);
    expect(calls.actions).toEqual([]);
    expect(Reflect.get({}, "polluted")).toBeUndefined();
  });

  test("a __proto__ key in the JSON body is a refused binding, not a prototype change", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const raw = `{"snapshot":${JSON.stringify(snapshot)},"bindings":{"__proto__":{"polluted":1}},"action":"add"}`;
    expect((await post(app, null, { raw })).status).toBe(400);
    expect(Reflect.get({}, "polluted")).toBeUndefined();
  });

  test("bindings must be an object", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    expect((await post(app, { snapshot, bindings: [["draft", "x"]], action: "add" })).status).toBe(400);
    expect((await post(app, { snapshot, bindings: "draft=x", action: "add" })).status).toBe(400);
  });
});

describe("the guard", () => {
  test("runs before every action", async () => {
    const app = liveApp({ identity: () => "guest" });
    let snapshot = await firstSnapshot(app);
    expect(calls.guard).toBe(1);
    for (let i = 0; i < 3; i++) {
      const result = await body(await post(app, { snapshot, bindings: { draft: "x" }, action: "add" }));
      snapshot = result.snapshot ?? "";
    }
    expect(calls.guard).toBe(4);
  });

  test("stops the action when it throws: Forbidden is a 403, redirect an instruction", async () => {
    const app = liveApp({ identity: () => "guest" });
    const snapshot = await firstSnapshot(app, "ada");
    const banned = await post(
      app,
      { snapshot, bindings: { draft: "x" }, action: "add" },
      { headers: { "x-user": "banned" } },
    );
    expect(banned.status).toBe(403);
    const nobody = await post(
      app,
      { snapshot, bindings: { draft: "x" }, action: "add" },
      { headers: { "x-user": "nobody" } },
    );
    expect(await body(nobody)).toEqual({ redirect: "/login" });
    expect(calls.actions).toEqual([]);
  });
});

describe("the rate-limit hook", () => {
  test("runs after the checks and before the guard; false refuses with 429", async () => {
    const seen: string[] = [];
    const app = liveApp({
      live: {
        rateLimit: ({ component, action, ctx, request }) => {
          seen.push(`${component}:${action}:${String(Reflect.get(ctx, "who") ?? "guest")}:${request.method}`);
          return action !== "rename";
        },
      },
    });
    const snapshot = await firstSnapshot(app);
    expect((await post(app, { snapshot, bindings: { draft: "x" }, action: "add" })).status).toBe(200);
    const limited = await post(app, { snapshot, action: "rename", args: ["a", true] });
    expect(limited.status).toBe(429);
    expect((await body(limited)).error).toBe("Too many requests.");
    expect((await post(app, { snapshot, action: "remove", args: ["bad"] })).status).toBe(422);
    expect(seen).toEqual(["test/live/Todos:add:guest:POST", "test/live/Todos:rename:guest:POST"]);
    expect(calls.guard).toBe(2);
  });

  test("may be async", async () => {
    const app = liveApp({ live: { rateLimit: () => Promise.resolve(false) } });
    const snapshot = await firstSnapshot(app);
    expect((await post(app, { snapshot, bindings: { draft: "x" }, action: "add" })).status).toBe(429);
  });
});

// Every error raised while an action request is handled answers in the endpoint's JSON, never an HTML page
// (decision 0850): the browser runtime reads the message, and a redirect must be an instruction, not a 3xx.
describe("errors around the endpoint answer in its JSON", () => {
  const type = (response: Response): string => response.headers.get("content-type") ?? "";
  const production = (logged: [unknown, string][]): Partial<WhippetOptions> => ({
    production: true,
    onError: (error, id) => logged.push([error, id]),
  });
  async function generic(response: Response, logged: [unknown, string][], status = 500): Promise<void> {
    expect(response.status).toBe(status);
    expect(type(response)).toContain("application/json");
    const text = await response.text();
    expect(text).not.toContain("hunter2");
    // Response text of the endpoint is always this JSON shape.
    const result = JSON.parse(text) as ActionResponse;
    expect(result.error).toBe(status === 500 ? "Something went wrong." : "Forbidden.");
    expect(logged).toHaveLength(1);
    expect(logged[0]?.[1]).toBe(result.id ?? "");
    expect(String(logged[0]?.[0])).toContain("hunter2");
  }
  const failing = (request: Request): Context => {
    const fail = request.headers.get("x-fail");
    if (fail === "error") throw new Error("context store hunter2 is down");
    if (fail === "redirect") throw redirect("/login");
    if (fail === "forbidden") throw new Forbidden("hunter2 may not");
    // Context may have required fields in this program (examples/admin); the endpoint reads none of them.
    return Object.create(null) as Context;
  };

  test("a throwing rate limit hook: the message in development, generic with an id in production", async () => {
    const rateLimit = (): boolean => {
      throw new Error("limiter hunter2 is down");
    };
    const dev = liveApp({ live: { rateLimit } });
    const devResponse = await post(dev, { snapshot: await firstSnapshot(dev), action: "add", args: [] });
    expect(devResponse.status).toBe(500);
    expect(type(devResponse)).toContain("application/json");
    expect((await body(devResponse)).error).toBe("limiter hunter2 is down");
    const logged: [unknown, string][] = [];
    const app = liveApp({ ...production(logged), live: { rateLimit } });
    await generic(await post(app, { snapshot: await firstSnapshot(app), action: "add", args: [] }), logged);
  });

  test("a throwing identity hook", async () => {
    const logged: [unknown, string][] = [];
    const app = liveApp({
      ...production(logged),
      identity: (ctx) => {
        const who = String(Reflect.get(ctx, "who") ?? "guest");
        if (who === "boom") throw new Error("identity store hunter2 is down");
        return who;
      },
    });
    const snapshot = await firstSnapshot(app);
    await generic(await post(app, { snapshot, action: "add", args: [] }, { headers: { "x-user": "boom" } }), logged);
    expect(calls.actions).toEqual([]);
  });

  test("an error reading the snapshot keys", async () => {
    const logged: [unknown, string][] = [];
    const keys = Promise.reject(new Error("key store hunter2 is down"));
    keys.catch(() => undefined);
    const config = liveConfig(
      {},
      { keys, identity: () => "guest", production: true, log: (error, id) => logged.push([error, id]) },
    );
    const request = new Request("http://localhost/_whippet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ snapshot: "a.b", action: "add" }),
    });
    // The endpoint reads nothing of the context before the snapshot; an empty one stands in for the plugin's.
    const ctx = Object.create(null) as ResolvedContext;
    await generic(await handleAction(request, ctx, config, () => undefined), logged);
  });

  test("a request body that fails while it is read", async () => {
    const logged: [unknown, string][] = [];
    const app = liveApp(production(logged));
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("socket hunter2 reset"));
      },
    });
    const response = await app.handle(
      new Request("http://localhost/_whippet", {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: stream,
      }),
    );
    await generic(response, logged);
  });

  test("the app's context throwing: a server error, a redirect instruction, Forbidden as a JSON 403", async () => {
    const logged: [unknown, string][] = [];
    const app = liveApp({ ...production(logged), context: ({ request }) => failing(request) });
    const snapshot = await firstSnapshot(app);
    await generic(await post(app, { snapshot, action: "add" }, { headers: { "x-fail": "error" } }), logged);
    const moved = await post(app, { snapshot, action: "add" }, { headers: { "x-fail": "redirect" } });
    expect(moved.status).toBe(200);
    expect((await body(moved)).redirect).toBe("/login");
    logged.length = 0;
    await generic(await post(app, { snapshot, action: "add" }, { headers: { "x-fail": "forbidden" } }), logged, 403);
  });

  test("a global hook of the app's own that throws; a thrown status(...) is still the app's answer", async () => {
    const logged: [unknown, string][] = [];
    const app = new Elysia()
      .onBeforeHandle({ as: "global" }, ({ request }) => {
        if (request.headers.get("x-fail") === "error") throw new Error("audit log hunter2 is full");
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- Elysia's own way to stop with a status.
        if (request.headers.get("x-fail") === "status") throw status(418, "Teapot.");
      })
      .use(liveApp(production(logged)));
    const snapshot = await firstSnapshot(app);
    await generic(await post(app, { snapshot, action: "add" }, { headers: { "x-fail": "error" } }), logged);
    const teapot = await post(app, { snapshot, action: "add" }, { headers: { "x-fail": "status" } });
    expect(teapot.status).toBe(418);
    expect(await teapot.text()).toBe("Teapot.");
  });

  test("the plugin's own cross-site check refuses an action in the endpoint's JSON", async () => {
    const logged: [unknown, string][] = [];
    const app = liveApp(production(logged));
    const snapshot = await firstSnapshot(app);
    const refused = await post(app, { snapshot, action: "add" }, { headers: { "sec-fetch-site": "cross-site" } });
    expect(refused.status).toBe(403);
    expect(type(refused)).toContain("application/json");
    const result = await body(refused);
    expect(result.error).toBe("Forbidden.");
    expect(logged.map(([, id]) => id)).toEqual([result.id ?? ""]);
    // Other unsafe requests keep the plain refusal.
    const other = await app.handle(
      new Request("http://localhost/", { method: "POST", headers: { "sec-fetch-site": "cross-site" } }),
    );
    expect(other.status).toBe(403);
    expect(await other.text()).toBe("Cross-site request refused.");
  });
});
