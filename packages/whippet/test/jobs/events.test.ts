/**
 * Events and listeners (decision 0576): `defineEvent`, `defineListener`, `emit` running inline listeners in order
 * and queueing queued ones as jobs, listener files with one or several listeners, and the recent events list.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { t } from "elysia";
import { defineEvent, defineListener } from "../../src/events/define";
import { addListener, clearListeners, emit, listenersOf, loadListener } from "../../src/events/listeners";
import { memoryBackend } from "../../src/jobs/memory";
import { jobsState, RECENT_EVENTS } from "../../src/jobs/state";
import { runJobs } from "../../src/jobs/worker";

const registered = defineEvent("user.registered", t.Object({ userId: t.Number() }));

beforeEach(() => {
  jobsState().backend = memoryBackend();
  clearListeners();
});
afterEach(() => {
  clearListeners();
});

describe("defineEvent and defineListener", () => {
  test("check names, handlers and payloads", () => {
    expect(registered.name).toBe("user.registered");
    expect(() => defineEvent("has space")).toThrow("the name must be letters");
    // @ts-expect-error -- a handler is required; checked at runtime for JavaScript callers.
    expect(() => defineListener(registered, null)).toThrow("the handler must be a function");
    expect(() => {
      registered.check({ userId: "x" });
    }).toThrow('event "user.registered": the payload does not match its schema at /userId');
    expect(Object.isFrozen(defineListener(registered, () => undefined, { queued: true }).options)).toBe(true);
  });
});

describe("emit", () => {
  test("runs inline listeners in id order and queues queued ones as jobs", async () => {
    const calls: string[] = [];
    addListener(
      "b-inline",
      defineListener(registered, ({ userId }, ctx) => {
        calls.push(`b ${String(userId)} ${ctx.event}`);
      }),
    );
    addListener(
      "a-queued",
      defineListener(
        registered,
        ({ userId }) => {
          calls.push(`a ${String(userId)}`);
        },
        { queued: true, retries: 1, backoff: "1s", timeout: "10s", queue: "events" },
      ),
    );
    addListener(
      "other",
      defineListener(defineEvent("user.deleted"), () => calls.push("other")),
    );
    expect(listenersOf("user.registered")).toEqual(["a-queued", "b-inline"]);
    await emit(registered, { userId: 7 });
    expect(calls).toEqual(["b 7 user.registered"]);
    const [queued] = await jobsState().backend.list("waiting", 5);
    expect(queued).toMatchObject({
      name: "listener:a-queued",
      queue: "events",
      maxAttempts: 2,
      payload: { payload: { userId: 7 } },
    });
    expect(await runJobs()).toEqual({ done: 1, retried: 0, failed: 0 });
    expect(calls).toEqual(["b 7 user.registered", "a 7"]);
    expect(jobsState().events.at(-1)).toMatchObject({ name: "user.registered", listeners: 2, queued: 1 });
  });

  test("refuses a payload that does not match, and stops at an inline listener that throws", async () => {
    await expect(emit(registered, { userId: "x" } as never)).rejects.toThrow("does not match its schema");
    const calls: string[] = [];
    addListener(
      "1",
      defineListener(registered, () => {
        throw new Error("first fails");
      }),
    );
    addListener(
      "2",
      defineListener(registered, () => calls.push("second")),
    );
    await expect(emit(registered, { userId: 1 })).rejects.toThrow("first fails");
    expect(calls).toEqual([]);
  });

  test("a string names an event without a schema; queued listeners need JSON", async () => {
    const seen: unknown[] = [];
    const created = defineEvent<ReturnType<typeof t.Unknown>>("post.created");
    addListener(
      "log",
      defineListener(created, (payload) => seen.push(payload)),
    );
    await emit("post.created", { id: 1 });
    expect(seen).toEqual([{ id: 1 }]);
    addListener(
      "later",
      defineListener(created, () => undefined, { queued: true }),
    );
    await expect(emit("post.created", { at: new Date() })).rejects.toThrow("payload.at is a Date");
    await emit("nobody.listens", null);
    expect(jobsState().events.at(-1)).toMatchObject({ name: "nobody.listens", listeners: 0 });
    for (let i = 0; i < RECENT_EVENTS + 5; i += 1) await emit("many", i);
    expect(jobsState().events).toHaveLength(RECENT_EVENTS);
  });
});

describe("loadListener", () => {
  test("registers one listener by file name, an array with .n, and refuses anything else", () => {
    const one = defineListener(registered, () => undefined);
    loadListener("users:welcome", "welcome.ts", { default: one });
    loadListener("audit", "audit.ts", { default: [one, one] });
    expect(listenersOf("user.registered")).toEqual(["audit.0", "audit.1", "users:welcome"]);
    expect(() => {
      loadListener("bad", "/app/listeners/bad.ts", { default: { handler: "no" } });
    }).toThrow("/app/listeners/bad.ts must export default defineListener(event, handler)");
    expect(() => {
      loadListener("none", "none.ts", null);
    }).toThrow("none.ts must export default");
  });
});
