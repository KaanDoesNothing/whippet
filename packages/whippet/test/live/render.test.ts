/* eslint-disable @typescript-eslint/require-await -- definitions written like compiled code, whose methods are always async. */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Elysia, t } from "elysia";
import { serverEntrySource } from "../../src/cli/build";
import { checkArgs, findAction } from "../../src/live/action";
import { attachLive, liveConfig, liveOf } from "../../src/live/config";
import { createRun } from "../../src/live/env";
import { assertJson, jsonCopy } from "../../src/live/json";
import { findLive, registerLive } from "../../src/live/registry";
import { decodeSnapshot, encodeSnapshot, instanceId, nowSeconds } from "../../src/live/snapshot";
import { failure, isFailure, type LiveDefinition } from "../../src/live/types";
import { hmacKeys, sign } from "../../src/server/keys";
import type { ResolvedContext } from "../../src/session/types";
import { load } from "../live-compiler/load";
import { calls, firstSnapshot, liveApp, Outer, readSnapshot, SECRET, Todos, todosLive } from "./fixtures";

beforeEach(() => {
  calls.guard = 0;
  calls.init = 0;
  calls.actions = [];
});

const ctx = (): ResolvedContext => {
  // A resolved context needs a session; these units never read it.
  const context = Object.create(null) as ResolvedContext;
  attachLive(
    context,
    liveConfig(
      {},
      { keys: hmacKeys(SECRET, "snapshot"), identity: () => "guest", production: false, log: () => undefined },
    ),
  );
  return context;
};

describe("first render", () => {
  test("wraps the component in its root element with a signed snapshot", async () => {
    const html = await Todos.render({ title: "Mine" }, { context: ctx() });
    expect(html).toMatch(/^<div data-whippet="[\w-]+\.[\w-]{43}" data-whippet-component="test\/live\/Todos">/);
    expect(html).toEndWith("<b>0</b></div>");
    const snapshot = /data-whippet="([^"]+)"/.exec(html)?.[1] ?? "";
    const data = readSnapshot(snapshot);
    expect(data).toMatchObject({ c: "test/live/Todos", p: { title: "Mine" }, u: "guest" });
    expect(Number(data.x) - Number(data.t)).toBe(7200);
    expect(await decodeSnapshot(await hmacKeys(SECRET, "snapshot"), snapshot)).not.toBeNull();
  });

  test("gives every render its own instance id", async () => {
    const app = liveApp();
    const a = readSnapshot(await firstSnapshot(app));
    const b = readSnapshot(await firstSnapshot(app));
    expect(a.i).not.toBe(b.i);
  });

  test("runs the guard before init: a refused visitor never runs init", async () => {
    const app = liveApp();
    const response = await app.handle(new Request("http://localhost/", { headers: { "x-user": "banned" } }));
    expect(response.status).toBe(403);
    expect(calls).toMatchObject({ guard: 1, init: 0 });
    const redirected = await app.handle(new Request("http://localhost/", { headers: { "x-user": "nobody" } }));
    expect(redirected.status).toBe(303);
    expect(redirected.headers.get("location")).toBe("/login");
  });

  test("needs the plugin", async () => {
    await expect(Todos.render({})).rejects.toThrow("Live component Todos (test/live/Todos) needs the whippet() plugin");
    await expect(Todos.render({}, { context: { user: null } })).rejects.toThrow("needs the whippet() plugin");
  });

  test("refuses a live component inside another one", async () => {
    await expect(Outer.render({}, { context: ctx() })).rejects.toThrow(
      "Live component Todos (test/live/Todos) is rendered inside live component Outer (test/live/Outer)",
    );
  });

  test("refuses props that a snapshot cannot hold", async () => {
    // A plain-JavaScript caller (or a loose type) passes a Date.
    const props = { title: new Date(0) } as unknown as { title: string };
    await expect(Todos.render(props, { context: ctx() })).rejects.toThrow("Todos props.title is a Date");
  });

  test("checks init's state against the schemas", async () => {
    const live: LiveDefinition = { ...todosLive, init: async () => ({ draft: 1, form: {}, page: 1, items: [] }) };
    registerLive({ id: "test/live/Bad", name: "Bad", live });
    const { renderLive } = await import("../../src/live/render");
    await expect(renderLive({ id: "test/live/Bad", name: "Bad", live }, {}, ctx())).rejects.toThrow(
      'Bad state "draft" is 1',
    );
    await expect(renderLive({ id: "test/live/Bad", name: "Bad", live }, null, ctx())).rejects.toThrow(
      'Bad state "draft"',
    );
  });
});

describe("registry", () => {
  test("importing a live component registers it; a re-evaluated module replaces it", () => {
    expect(findLive("test/live/Todos")?.live).toBe(todosLive);
    const replacement = { id: "test/live/Replaced", name: "Replaced", live: todosLive };
    registerLive({ ...replacement, name: "First" });
    registerLive(replacement);
    expect(findLive("test/live/Replaced")?.name).toBe("Replaced");
    expect(findLive("test/live/Nothing")).toBeUndefined();
  });

  test("a compiled fixture from another test directory does not take over these ids (decision 0820)", async () => {
    // Bun runs every test file in one process with one registry: the live-compiler Todos fixture once registered
    // under test/live/Todos too, and these tests then ran against it whenever Bun ordered that file first.
    const compiled = await load("Todos");
    expect(compiled.id).not.toBe("test/live/Todos");
    expect(findLive("test/live/Todos")?.live).toBe(todosLive);
  });
});

describe("actions", () => {
  test("a record with a normal prototype still only exposes own, non-reserved names", () => {
    const live: LiveDefinition = { ...todosLive, actions: { toString: { params: [], run: async () => undefined } } };
    expect(findAction(live, "toString")).toBeUndefined();
    expect(findAction(live, "valueOf")).toBeUndefined();
    const broken = { ...todosLive, actions: { half: { params: "x", run: 1 } } } as unknown as LiveDefinition;
    expect(findAction(broken, "half")).toBeUndefined();
  });

  test("checkArgs needs one matching value per parameter", () => {
    const action = { params: [t.Number(), t.String()], run: async () => undefined };
    expect(checkArgs(action, [1, "a"])).toBe(true);
    expect(checkArgs(action, [1])).toBe(false);
    expect(checkArgs(action, [1, 2])).toBe(false);
  });
});

describe("env", () => {
  test("dispatch checks event names and details", () => {
    const run = createRun({}, {}, ctx());
    run.env.dispatch("saved");
    expect(run.events).toEqual([{ name: "saved", detail: null }]);
    expect(() => {
      run.env.dispatch("1bad");
    }).toThrow('dispatch("1bad")');
    expect(() => {
      run.env.dispatch("ok", () => 1);
    }).toThrow('dispatch("ok") detail is a function');
  });

  test("fail keeps the first value per key, including keys such as __proto__", () => {
    const run = createRun({}, {}, ctx());
    const first = run.env.fail({ __proto__: "a" });
    run.env.fail(JSON.parse('{"__proto__":"one","x":"two"}') as Record<string, string>);
    run.env.fail({ x: "three" });
    expect(isFailure(first)).toBe(true);
    expect(Object.entries(run.errors)).toEqual([
      ["__proto__", "one"],
      ["x", "two"],
    ]);
    expect(isFailure({})).toBe(false);
    expect(failure({ a: "b" }).errors).toEqual({ a: "b" });
  });

  test("loads are empty until set", () => {
    const run = createRun({}, {}, ctx());
    expect(run.env.loads).toEqual({});
    run.setLoads({ a: 1 });
    expect(run.env.loads).toEqual({ a: 1 });
  });
});

describe("json", () => {
  test.each([
    [{ a: new Map() }, "x.a is a Map"],
    [{ a: [1, undefined] }, "x.a[1] is a undefined"],
    [{ a: Number.NaN }, "x.a is NaN"],
    [{ a: 1n }, "x.a is a bigint"],
    [{ a: Object.create({ kind: "point" }) as object }, "x.a is a class instance"],
  ])("refuses %p", (value, message) => {
    expect(() => {
      assertJson(value, "x");
    }).toThrow(message);
  });

  test("refuses cycles but accepts shared references", () => {
    const shared = { a: 1 };
    expect(() => {
      assertJson({ b: shared, c: shared, n: Object.create(null) as object }, "x");
    }).not.toThrow();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(() => {
      assertJson(cycle, "x");
    }).toThrow("x.self refers to itself");
  });

  test("jsonCopy drops undefined properties", () => {
    expect(jsonCopy<object>({ a: 1, b: undefined })).toEqual({ a: 1 });
  });
});

describe("snapshot encoding", () => {
  test("decodes only well-formed, signed snapshots", async () => {
    const keys = await hmacKeys(SECRET, "snapshot");
    const snapshot = { c: "a", i: "b", b: "c", p: {}, s: {}, u: "d", t: 1, x: 2 };
    expect(await decodeSnapshot(keys, await encodeSnapshot(keys, snapshot))).toEqual(snapshot);
    const signed = async (text: string): Promise<string> => {
      const payload = Buffer.from(text).toString("base64url");
      return `${payload}.${await sign(keys, payload)}`;
    };
    expect(await decodeSnapshot(keys, await signed("not json"))).toBeNull();
    expect(await decodeSnapshot(keys, await signed("[]"))).toBeNull();
    expect(await decodeSnapshot(keys, await signed(JSON.stringify({ ...snapshot, p: [] })))).toBeNull();
    expect(await decodeSnapshot(keys, await signed(JSON.stringify({ ...snapshot, x: "2" })))).toBeNull();
    expect(await decodeSnapshot(keys, 1)).toBeNull();
  });

  test("purposes are separate: a session-key signature is not a snapshot", async () => {
    const payload = Buffer.from("{}").toString("base64url");
    const token = `${payload}.${await sign(await hmacKeys(SECRET, "session"), payload)}`;
    expect(await decodeSnapshot(await hmacKeys(SECRET, "snapshot"), token)).toBeNull();
  });

  test("verification uses WebCrypto's constant-time verify", async () => {
    const keys = await hmacKeys(SECRET, "snapshot");
    const token = await encodeSnapshot(keys, { c: "a", i: "b", b: "c", p: {}, s: {}, u: "d", t: 1, x: 2 });
    const spy = spyOn(crypto.subtle, "verify");
    try {
      await decodeSnapshot(keys, token);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  test("instance ids and times", () => {
    expect(instanceId()).toMatch(/^[\w-]{22}$/);
    expect(nowSeconds(1_500)).toBe(1);
  });
});

describe("configuration", () => {
  const base = { keys: hmacKeys(SECRET, "snapshot"), identity: () => "guest", production: false, log: () => undefined };
  const saved = Bun.env.WHIPPET_BUILD_ID;
  afterEach(() => {
    if (saved === undefined) delete Bun.env.WHIPPET_BUILD_ID;
    else Bun.env.WHIPPET_BUILD_ID = saved;
  });

  test("defaults, durations and limits", () => {
    const config = liveConfig({ expiry: "30m", maxBody: 4096 }, base);
    expect(config.expiry).toBe(1800);
    expect(config.maxBody).toBe(4096);
    expect(liveConfig({}, base).maxBody).toBe(1024 * 1024);
    expect(() => liveConfig({ maxBody: 10 }, base)).toThrow("at least 1024");
    expect(() => liveConfig({ maxBody: 1.5e3 + 0.5 }, base)).toThrow("whole number");
    expect(() => liveConfig({ buildId: "" }, base)).toThrow("the build id is empty");
    // A typo in a plain-JavaScript config.
    expect(() => liveConfig({ expiry: "2 hours" as "2h" }, base)).toThrow("whippet: live.expiry:");
    expect(() => new Elysia().use(liveApp({ live: { maxBody: 1 } }))).toThrow("maxBody");
  });

  test("the build id comes from the option, else WHIPPET_BUILD_ID, else the process", () => {
    expect(liveConfig({ buildId: "mine" }, base).buildId).toBe("mine");
    Bun.env.WHIPPET_BUILD_ID = "from-build";
    expect(liveConfig({}, base).buildId).toBe("from-build");
    delete Bun.env.WHIPPET_BUILD_ID;
    const a = liveConfig({}, base).buildId;
    expect(a).toMatch(/^[\da-f-]{36}$/);
    expect(liveConfig({}, base).buildId).toBe(a);
  });

  test("whippet build gives every process of one build the same id", () => {
    const source = serverEntrySource("/site", ["app/pages/index.whip"], undefined, "build-42");
    expect(source).toContain('process.env.WHIPPET_BUILD_ID ||= "build-42";');
    expect(serverEntrySource("/site", [])).toMatch(/WHIPPET_BUILD_ID \|\|= "[\da-f-]{36}"/);
  });

  test("liveOf finds only a configuration attached by the plugin", () => {
    expect(liveOf(null)).toBeUndefined();
    expect(liveOf({})).toBeUndefined();
    expect(liveOf(ctx())).toBeDefined();
  });
});
