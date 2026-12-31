/**
 * Feature flags (decisions 0547 to 0549): definitions, stable bucketing, the order of rules, overrides in storage,
 * `ctx.flags` in pages and API routes, and `whippet flags`.
 */
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { ResolvedContext } from "../../src/session/types";
import { runFlagsCommand } from "../../src/cli/flags";
import { createStorage } from "../../src/storage/storage";
import { memoryDriver } from "../../src/storage/memory";
import {
  bucket,
  checkFlags,
  decideFlag,
  defineFlags,
  publicFlags,
  rolesOf,
  setFlag,
  type FlagsOption,
} from "../../src/flags/index";
import { configureFlags, createFlagState, flagValues } from "../../src/flags/store";
import { createTestApp, signIn, testContext } from "../../src/test";
import { configureMailer, mailer } from "../../src/email/mailer";
import { createEngine } from "../../src/engine";
import { disableTracing, enableTracing } from "../../src/devtools/trace";
import {
  clearDevtoolsSections,
  devtoolsSection,
  registerDevtoolsSection,
  sectionsData,
} from "../../src/devtools/sections";

const root = join(import.meta.dir, "fixture");
// A context is all the rules read; the fields tests need are set, the rest is never touched.
const ctx = (fields: Record<string, unknown> = {}): ResolvedContext => fields as unknown as ResolvedContext;

afterEach(() => {
  configureFlags(null);
  configureMailer(null);
});

describe("definitions", () => {
  test("checkFlags accepts good definitions and names bad ones", () => {
    const good: FlagsOption = { newCheckout: { default: false, rollout: { percent: 20 }, allow: ["admin"] } };
    expect(checkFlags(good)).toBe(good);
    expect(defineFlags(good)).toBe(good);
    expect(() => checkFlags({ "new-checkout": {} })).toThrow('"new-checkout" is not a flag name');
    expect(() => checkFlags({ a: [] as never })).toThrow("flags.a: use an object");
    expect(() => checkFlags({ a: { default: "yes" as never } })).toThrow("flags.a.default");
    expect(() => checkFlags({ a: { rollout: { percent: 120 } } })).toThrow("rollout.percent");
    expect(() => checkFlags({ a: { allow: "admin" as never } })).toThrow("flags.a.allow");
    expect(() => checkFlags({ a: { deny: [1] as never } })).toThrow("flags.a.deny");
  });

  test("bucket is stable, between 0 and 100, and spreads identities", () => {
    expect(bucket("newCheckout", "user-42")).toBe(bucket("newCheckout", "user-42"));
    const buckets = Array.from({ length: 2000 }, (_, i) => bucket("newCheckout", `user-${String(i)}`));
    expect(buckets.every((value) => value >= 0 && value < 100)).toBe(true);
    const under20 = buckets.filter((value) => value < 20).length;
    expect(under20).toBeGreaterThan(300);
    expect(under20).toBeLessThan(500);
    // Another flag buckets the same identity independently.
    expect(buckets.slice(0, 50)).not.toEqual(
      Array.from({ length: 50 }, (_, i) => bucket("other", `user-${String(i)}`)),
    );
  });

  test("rolesOf reads role and roles from the context and its user", () => {
    expect(rolesOf({ role: "admin", roles: ["a", 1], user: { role: "staff", roles: ["b"] } })).toEqual([
      "a",
      "admin",
      "b",
      "staff",
    ]);
    expect(rolesOf(null)).toEqual([]);
    expect(rolesOf({ user: "x" })).toEqual([]);
  });

  test("rules apply in order: identity override, override, deny, allow, rollout, default", () => {
    const definition = {
      default: false,
      rollout: { percent: 100 },
      allow: ["admin", (c: ResolvedContext) => Reflect.get(c, "beta") === true],
      deny: ["banned"],
    };
    const request = (identity: string, fields: Record<string, unknown> = {}) => ({ identity, ctx: ctx(fields) });
    expect(decideFlag("f", definition, { value: false, identities: { "user-1": true } }, request("user-1"))).toBe(true);
    expect(decideFlag("f", definition, { value: false, identities: {} }, request("user-1"))).toBe(false);
    expect(decideFlag("f", definition, null, request("banned"))).toBe(false);
    expect(decideFlag("f", definition, null, request("x", { role: "banned", user: { role: "admin" } }))).toBe(false);
    expect(decideFlag("f", { allow: ["admin"] }, null, request("x", { user: { role: "admin" } }))).toBe(true);
    expect(decideFlag("f", { allow: definition.allow }, null, request("x", { beta: true }))).toBe(true);
    expect(decideFlag("f", { rollout: { percent: 0 } }, null, request("x"))).toBe(false);
    expect(decideFlag("f", definition, null, request("x"))).toBe(true);
    expect(decideFlag("f", { default: true }, { value: null, identities: {} }, request("x"))).toBe(true);
    expect(decideFlag("f", {}, null, request("x"))).toBe(false);
  });
});

describe("overrides and ctx.flags", () => {
  const definitions = checkFlags({ beta: { default: false }, shown: { default: true, public: true } });

  test("set stores overrides that this process sees at once and others after a reload", async () => {
    const store = createStorage({ "": memoryDriver() });
    const state = createFlagState(definitions, () => store, -1);
    await state.ready();
    await state.set("beta", true);
    expect(state.override("beta")).toEqual({ value: true, identities: {} });
    expect(await store.get("flags:beta")).toEqual({ value: true, identities: {} });
    await state.set("beta", false, "user-1");
    await state.set("beta", null);
    expect(state.override("beta")).toEqual({ value: null, identities: { "user-1": false } });
    await state.set("beta", null, "user-1");
    expect(state.override("beta")).toBeNull();
    expect(await store.has("flags:beta")).toBe(false);
    await expect(state.set("nope", true)).rejects.toThrow('there is no flag "nope". Known flags: beta, shown.');
    await expect(createFlagState({}, () => store).set("x", true)).rejects.toThrow("Define it under `flags`");

    const other = createFlagState(definitions, () => store, -1);
    await store.set("flags:shown", { value: false, identities: { a: true, b: "x" } });
    await store.set("flags:beta", "garbage");
    await other.ready();
    expect(other.override("shown")).toEqual({ value: false, identities: { a: true } });
    expect(other.override("beta")).toBeNull();
    // Old overrides are read again in the background.
    await store.set("flags:shown", { value: true, identities: {} });
    await other.ready();
    await Bun.sleep(5);
    expect(other.override("shown")?.value).toBe(true);
    await createFlagState({}, () => store).ready();
  });

  test("flagValues decides once, hides private flags, and publicFlags lists public ones", async () => {
    const store = createStorage({ "": memoryDriver() });
    const state = createFlagState(definitions, () => store);
    await state.ready();
    let asked = 0;
    const flags = flagValues(state, ctx(), () => {
      asked += 1;
      return "guest";
    });
    expect(Reflect.get(flags, "beta")).toBe(false);
    expect(Reflect.get(flags, "beta")).toBe(false);
    expect(asked).toBe(1);
    expect(Object.keys(flags)).toEqual(["shown"]);
    expect(JSON.stringify(flags)).toBe('{"shown":true}');
    expect(publicFlags({ flags })).toEqual({ shown: true });
  });

  test("setFlag needs an app with flags", async () => {
    expect(() => setFlag("beta", true)).toThrow("no app with `flags` has started");
    const store = createStorage({ "": memoryDriver() });
    configureFlags(createFlagState(definitions, () => store));
    await setFlag("beta", true, { identity: "user-9" });
    expect(await store.get("flags:beta")).toEqual({ value: null, identities: { "user-9": true } });
  });

  test("testContext gives components flags and the mailer", () => {
    const context = testContext({ context: {} });
    expect(Object.keys(context.flags)).toEqual([]);
    expect(() => context.email).toThrow("there is no mailer");
    const own = testContext({ context: { flags: { x: true }, email: "kept" } });
    const kept: unknown = Reflect.get(own, "email");
    expect(kept).toBe("kept");
  });
});

describe("in an app", () => {
  test("ctx.flags follows identity and overrides, and ctx.email sends to the outbox", async () => {
    const app = await createTestApp({ root });
    expect((await app.page("/")).text("#beta")).toBe("Beta off");
    await signIn(app, { userId: 7 });
    expect((await app.page("/")).text("#beta")).toBe("Beta on");
    await setFlag("beta", false, { identity: "user-7" });
    expect((await app.page("/")).text("#beta")).toBe("Beta off");
    await setFlag("beta", null, { identity: "user-7" });

    const response = await app.fetch("/api/hello", { method: "POST" });
    // Only the public flag reaches JSON.
    expect(await response.json()).toEqual({ subject: "Hello, Ada", flags: { banner: true } });
    expect(mailer().outbox?.last("ada@example.com")?.message.text).toBe("Hello, Ada!");
  });

  test("a context field named flags or email is refused only when the feature is on", async () => {
    const app = await createTestApp({ root, config: { context: () => ({ email: "x" }) } });
    expect((await app.handle(new Request("http://localhost/"))).status).toBe(500);
    const plain = await createTestApp({
      root,
      config: { context: () => ({ flags: 1, email: "x" }), flags: undefined, email: undefined } as never,
    });
    // Without the features, the app's own fields stay.
    expect((await plain.handle(new Request("http://localhost/"))).status).toBe(200);
    const flagsOnly = await createTestApp({
      root,
      config: { context: () => ({ flags: 1 }), email: undefined } as never,
    });
    expect((await flagsOnly.handle(new Request("http://localhost/"))).status).toBe(500);
  });
});

describe("the engine under whippet dev", () => {
  test("registers the Emails and Flags DevTools sections and starts the mailer", async () => {
    enableTracing(root);
    try {
      const engine = createEngine(
        { email: { from: "hi@acme.test" }, flags: { beta: {} } },
        { root, buildId: () => "x", env: {} },
      );
      engine.start();
      await engine.ready();
      for (let i = 0; i < 50 && devtoolsSection("flags") === undefined; i += 1) await Bun.sleep(10);
      expect(devtoolsSection("flags")).toBeDefined();
      expect(devtoolsSection("emails")).toBeDefined();
      registerDevtoolsSection("broken", {
        data: () => {
          throw new Error("no data");
        },
      });
      registerDevtoolsSection("odd", {
        data: () => {
          // A thrown value that is not an Error is reported as text too.
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- sections may throw anything.
          throw "odd";
        },
      });
      const data = await sectionsData();
      expect(data.broken).toEqual({ error: "no data" });
      expect(data.odd).toEqual({ error: "odd" });
      await engine.stop();
    } finally {
      disableTracing();
      clearDevtoolsSections();
    }
  });
});

describe("whippet flags", () => {
  const project = join(import.meta.dir, "cli-fixture");
  const output: string[] = [];
  const io = { cwd: project, stdout: (line: string) => output.push(line), stderr: (line: string) => output.push(line) };
  afterAll(() => {
    rmSync(join(project, ".whippet"), { recursive: true, force: true });
  });

  test("sets, lists and clears overrides in shared storage", async () => {
    output.length = 0;
    expect(await runFlagsCommand(["set", "beta", "on"], io)).toBe(0);
    expect(await runFlagsCommand(["set", "beta", "off", "--for", "user-1"], io)).toBe(0);
    expect(await runFlagsCommand(["list"], io)).toBe(0);
    expect(output).toContain("beta: on (user-1=off)");
    expect(output).toContain("other: rules");
    expect(await runFlagsCommand(["set", "beta", "clear"], io)).toBe(0);
    expect(await runFlagsCommand(["set", "beta", "clear", "--for", "user-1"], io)).toBe(0);
    expect(output.at(-1)).toBe("whippet flags: beta follows its rules for user-1.");
    expect(await runFlagsCommand(["set", "nope", "on"], io)).toBe(1);
  });

  test("refuses usage mistakes and memory storage", async () => {
    output.length = 0;
    expect(await runFlagsCommand([], io)).toBe(2);
    expect(await runFlagsCommand(["set"], io)).toBe(2);
    expect(await runFlagsCommand(["set", "beta", "maybe"], io)).toBe(2);
    expect(await runFlagsCommand(["set", "beta", "on", "--for"], io)).toBe(2);
    expect(await runFlagsCommand(["list", "--bad"], io)).toBe(2);
    const memory = { ...io, cwd: root };
    expect(await runFlagsCommand(["set", "beta", "on"], memory)).toBe(1);
    expect(output.at(-1)).toContain("Mount a driver at `flags`");
    expect(await runFlagsCommand(["list"], memory)).toBe(0);
    expect(output.at(-1)).toContain("in memory");
    const none = { ...io, cwd: join(import.meta.dir, "..", "test-utils", "fixture") };
    expect(await runFlagsCommand(["list"], none)).toBe(0);
    expect(await runFlagsCommand(["set", "a", "on"], none)).toBe(1);
  });
});
