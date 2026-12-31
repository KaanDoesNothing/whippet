/**
 * Request cancellation in parts (decision 0825): the signal of a context, the stream's end, `fetch` lines, the data
 * layer's `withSignal` on SQLite, spans and the plugin's answers to a request whose client is gone.
 */
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import {
  CANCEL_REASONS,
  attachSignal,
  cancelRequest,
  cancelledResponse,
  isCancellation,
  isCancelled,
  within,
} from "../../src/server/cancel";
import { fetchData, withFetchScope, type FetchScope } from "../../src/server/fetch";
import { streamBody } from "../../src/server/stream";
import { requestFinished, requestStarted } from "../../src/telemetry/http";
import { CANCELLED, setPipeline, withSpan, type FinishedSpan } from "../../src/telemetry/tracer";
import { testContext } from "../../src/test/render";
import { freshData } from "../data/fixtures";
import { events, seen, waitFor } from "./probe";

/** A context as the plugin makes them: an object without a prototype. */
const bare = (): Record<string, unknown> => Object.create(null) as Record<string, unknown>;
const signalOf = (context: object): AbortSignal => Reflect.get(context, "signal") as AbortSignal;

describe("ctx.signal", () => {
  test("is made on first read, hidden from spreading, and aborts with an AbortError when the client leaves", () => {
    const client = new AbortController();
    const context = bare();
    attachSignal(context, new Request("http://x/", { signal: client.signal }));
    expect(Object.keys(context)).toEqual([]);
    const signal = signalOf(context);
    expect(signalOf(context)).toBe(signal);
    expect(signal.aborted).toBe(false);
    expect(isCancelled(context)).toBe(false);
    client.abort();
    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBeInstanceOf(DOMException);
    expect((signal.reason as DOMException).name).toBe("AbortError");
    expect((signal.reason as DOMException).message).toBe(CANCEL_REASONS.disconnected);
    expect(isCancelled(context)).toBe(true);
  });

  test("read after the client left, it is aborted already; isCancelled sees it without reading the signal", () => {
    const client = new AbortController();
    const context = bare();
    attachSignal(context, new Request("http://x/", { signal: client.signal }));
    client.abort();
    expect(isCancelled(context)).toBe(true);
    expect((signalOf(context).reason as Error).message).toBe(CANCEL_REASONS.disconnected);
    const later = bare();
    attachSignal(later, new Request("http://x/", { signal: client.signal }));
    expect(signalOf(later).aborted).toBe(true);
  });

  test("an in-process request stopped by its line's time limit keeps the TimeoutError", () => {
    const context = bare();
    const timeout = new DOMException("The operation timed out.", "TimeoutError");
    attachSignal(context, new Request("http://x/", { signal: AbortSignal.abort(timeout) }));
    expect(signalOf(context).reason).toBe(timeout);
    expect(isCancellation(timeout)).toBe(false);
  });

  test("cancelRequest aborts once, before or after the first read; the first reason stays", () => {
    const early = bare();
    attachSignal(early, null);
    cancelRequest(early, "stopped");
    cancelRequest(early, "complete");
    expect((signalOf(early).reason as Error).message).toBe(CANCEL_REASONS.stopped);
    const late = bare();
    attachSignal(late, new Request("http://x/"));
    const signal = signalOf(late);
    cancelRequest(late, "complete");
    expect((signal.reason as Error).message).toBe(CANCEL_REASONS.complete);
    expect(isCancelled(late)).toBe(true);
    // A body cancelled because the connection closed says the client disconnected.
    const closed = new AbortController();
    const gone = bare();
    attachSignal(gone, new Request("http://x/", { signal: closed.signal }));
    closed.abort();
    cancelRequest(gone, "stopped");
    expect((signalOf(gone).reason as Error).message).toBe(CANCEL_REASONS.disconnected);
    // Contexts the plugin did not make are left alone.
    cancelRequest(bare(), "stopped");
    expect(isCancelled(bare())).toBe(false);
    expect(isCancelled(undefined)).toBe(false);
  });

  test("a signal field of the app's own context wins", () => {
    const own = new AbortController().signal;
    const context = Object.assign(bare(), { signal: own });
    attachSignal(context, new Request("http://x/"));
    expect(signalOf(context)).toBe(own);
    cancelRequest(context, "stopped");
    expect(own.aborted).toBe(false);
    expect(isCancelled(context)).toBe(true);
  });

  test("a test context has a signal that never aborts, unless the test brings its own", () => {
    expect(testContext().signal.aborted).toBe(false);
    const own = AbortSignal.abort();
    expect(testContext({ context: { signal: own } }).signal).toBe(own);
  });
});

describe("helpers", () => {
  test("isCancellation: an AbortError, or an error caused by one, a few links deep", () => {
    const abort = new DOMException("gone", "AbortError");
    expect(isCancellation(abort)).toBe(true);
    expect(isCancellation(new Error("wrapped", { cause: new Error("again", { cause: abort }) }))).toBe(true);
    let deep: unknown = abort;
    for (let i = 0; i < 6; i += 1) deep = new Error("deep", { cause: deep });
    expect(isCancellation(deep)).toBe(false);
    expect(isCancellation(new Error("boom"))).toBe(false);
    expect(isCancellation("AbortError")).toBe(false);
    expect(isCancellation(null)).toBe(false);
  });

  test("within: the work's result, or the signal's reason once it aborts", async () => {
    expect(await within(new AbortController().signal, Promise.resolve(1))).toBe(1);
    const controller = new AbortController();
    const waiting = within(controller.signal, new Promise(() => undefined));
    controller.abort(new DOMException("stop", "AbortError"));
    await expect(waiting).rejects.toThrow("stop");
    const odd = new AbortController();
    const other = within(odd.signal, new Promise(() => undefined));
    odd.abort("plain");
    await expect(other).rejects.toThrow("plain");
    expect(() => within(AbortSignal.abort(), Promise.resolve(1))).toThrow();
  });

  test("the answer to a client that is gone is empty and never cached", async () => {
    const response = cancelledResponse();
    expect(response.status).toBe(499);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
  });
});

describe("streamed bodies", () => {
  async function* none(): AsyncGenerator<{ id: string; html: string }> {
    // Never yields: the reader cancels first.
    await new Promise(() => undefined);
    yield { id: "1", html: "" };
  }

  test("say `stopped` when cancelled and `complete` after the tail", async () => {
    const heard: string[] = [];
    const stopped = streamBody(
      "<p>",
      none(),
      () => Promise.resolve("</p>"),
      (why) => heard.push(why),
    );
    const reader = stopped.getReader();
    await reader.read();
    await reader.cancel();
    async function* empty(): AsyncGenerator<{ id: string; html: string }> {
      // Nothing deferred: the stream goes straight to its tail.
      await Promise.resolve();
      yield* [];
    }
    const done = streamBody(
      "<p>",
      empty(),
      () => Promise.resolve("</p>"),
      (why) => heard.push(why),
    );
    expect(await new Response(done).text()).toBe("<p></p>");
    expect(heard).toEqual(["stopped", "complete"]);
  });
});

describe("fetch lines", () => {
  const scope = (signal: AbortSignal): FetchScope => ({
    request: new Request("http://site.test/page"),
    dispatch: (request) =>
      new Promise((resolve, reject) => {
        // The app's own handler: it stops when its request's signal does.
        request.signal.addEventListener(
          "abort",
          () => {
            reject(request.signal.reason as Error);
          },
          { once: true },
        );
        setTimeout(() => {
          resolve(Response.json("late"));
        }, 2000);
      }),
    origins: [],
    apiBase: undefined,
    clientOnly: false,
    signal: () => signal,
  });

  test("a line stops when the visitor leaves; its error says why", async () => {
    const controller = new AbortController();
    const started = performance.now();
    const result = withFetchScope(scope(controller.signal), () =>
      fetchData({ id: "c", name: "a", url: () => "/api/slow" }),
    );
    setTimeout(() => {
      controller.abort(new DOMException(CANCEL_REASONS.disconnected, "AbortError"));
    }, 50);
    const settled = await result;
    expect(performance.now() - started).toBeLessThan(1000);
    expect(settled.data).toBeNull();
    expect(settled.error).toEqual({ status: 0, message: CANCEL_REASONS.disconnected });
  });

  test("a reason that is not an error still reads as text", async () => {
    const result = await withFetchScope(scope(AbortSignal.abort("plain reason")), () =>
      fetchData({ id: "c", name: "b", url: () => "/api/slow" }),
    );
    expect(result.error).toEqual({ status: 0, message: "plain reason" });
  });
});

describe("db.withSignal on SQLite", () => {
  test("runs queries while the signal is open, and refuses them once it aborted", async () => {
    const db = freshData();
    const controller = new AbortController();
    const scoped = db.withSignal(controller.signal);
    await scoped.users.insert({ email: "ada@example.com", name: "Ada" });
    expect(await scoped.users.count()).toBe(1);
    expect(await scoped.primary.users.count()).toBe(1);
    controller.abort(new DOMException(CANCEL_REASONS.disconnected, "AbortError"));
    await expect(scoped.users.all()).rejects.toThrow(CANCEL_REASONS.disconnected);
    await expect(scoped.sql`SELECT 1`).rejects.toThrow(CANCEL_REASONS.disconnected);
    // The data object itself is untouched.
    expect(await db.users.count()).toBe(1);
    await db.close();
  });

  test("a query waiting for another's transaction stops when its signal aborts; a transaction rolls back", async () => {
    const db = freshData();
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holding = db.transaction(async (tx) => {
      await tx.users.insert({ email: "grace@example.com", name: "Grace" });
      await released;
    });
    const controller = new AbortController();
    const waiting = db.withSignal(controller.signal).users.count();
    controller.abort(new DOMException(CANCEL_REASONS.disconnected, "AbortError"));
    await expect(waiting).rejects.toThrow(CANCEL_REASONS.disconnected);
    release();
    await holding;
    const stopped = new AbortController();
    const inside = db.withSignal(stopped.signal).transaction(async (tx) => {
      await tx.users.insert({ email: "linus@example.com", name: "Linus" });
      stopped.abort(new DOMException(CANCEL_REASONS.disconnected, "AbortError"));
      await tx.users.insert({ email: "ken@example.com", name: "Ken" });
    });
    await expect(inside).rejects.toThrow(CANCEL_REASONS.disconnected);
    expect((await db.users.all()).map((user) => user.name)).toEqual(["Grace"]);
    await db.close();
  });
});

describe("spans", () => {
  let ended: FinishedSpan[] = [];
  afterEach(() => {
    setPipeline(null);
  });

  test("an abort marks the span cancelled, not failed; a failure still fails it", async () => {
    ended = [];
    setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
    await expect(
      withSpan("load", {}, () => Promise.reject(new DOMException(CANCEL_REASONS.disconnected, "AbortError"))),
    ).rejects.toThrow();
    await expect(withSpan("render", {}, () => Promise.reject(new Error("boom")))).rejects.toThrow();
    expect(ended[0]?.attributes[CANCELLED]).toBe(true);
    expect(ended[0]?.status.code).toBe(0);
    expect(ended[0]?.events).toEqual([]);
    expect(ended[1]?.attributes[CANCELLED]).toBeUndefined();
    expect(ended[1]?.status.code).toBe(2);
  });

  test("the request span of a client that left says cancelled", () => {
    ended = [];
    setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
    const client = new AbortController();
    const request = new Request("http://x/slow", { signal: client.signal });
    requestStarted(request);
    client.abort();
    requestFinished({ request, set: {} });
    const kept = new Request("http://x/fast");
    requestStarted(kept);
    requestFinished({ request: kept, set: {} });
    expect(ended.map((span) => span.attributes[CANCELLED])).toEqual([true, undefined]);
  });
});

describe("the plugin", () => {
  const root = mkdtempSync(join(import.meta.dir, ".project-"));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const write = (path: string, text: string): void => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write(
    "app/pages/_layout.whip",
    `html
  head
    @whippetHead
  body
    @children
`,
  );
  write(
    "app/pages/stream.whip",
    `@import { waitFor } from "../../../probe"

@route
  load late = defer(waitFor(ctx.signal, "late", 3000))

h1 Shell
@await late
  p {late}
@pending
  p Waiting
`,
  );
  write(
    "app/pages/caught.whip",
    `@import { waitFor } from "../../../probe"

@route
  load late = defer(waitFor(ctx.signal, "caught", 3000))

@await late
  p {late}
@pending
  p Waiting
@catch error
  p Stopped
`,
  );
  write(
    "app/pages/broken.whip",
    `@route
  load value = Promise.reject(Object.assign(new Error("mine"), { name: "AbortError" }))

p {value}
`,
  );
  const logged: string[] = [];
  const app = new Elysia().use(
    whippet({
      secret: "x".repeat(32),
      context: (): Context => Object.create(null) as Context,
      identity: () => "guest",
      production: true,
      root,
      pages: "app/pages",
      onError: (error) => void logged.push(String(error)),
      logging: {
        channels: {
          memory: { driver: "custom", write: (record) => void logged.push(`${record.level} ${record.message}`) },
        },
      },
    }),
  );

  test("a reader that stops a streamed page aborts its deferred load: the reader stopped", async () => {
    events.length = 0;
    const response = await app.handle(new Request("http://localhost/stream"));
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    expect(await seen("abort late")).toBe(`abort late: AbortError ${CANCEL_REASONS.stopped}`);
    expect(logged.filter((line) => line.startsWith("error"))).toEqual([]);
  });

  test("a stopped load with @catch renders nothing anyone reads, and logs nothing", async () => {
    events.length = 0;
    logged.length = 0;
    const response = await app.handle(new Request("http://localhost/caught"));
    const reader = response.body?.getReader();
    await reader?.read();
    await reader?.cancel();
    expect(await seen("abort caught")).toBe(`abort caught: AbortError ${CANCEL_REASONS.stopped}`);
    expect(logged.filter((line) => line.startsWith("error"))).toEqual([]);
  });

  test("an AbortError of the app's own, with the client still there, is a server error as before", async () => {
    logged.length = 0;
    const response = await app.handle(new Request("http://localhost/broken"));
    expect(response.status).toBe(500);
    expect(logged.some((line) => line.includes("AbortError"))).toBe(true);
  });

  test("an abort while the client is gone gets the empty answer and no log record", async () => {
    logged.length = 0;
    const client = new AbortController();
    client.abort();
    const response = await app.handle(new Request("http://localhost/broken", { signal: client.signal }));
    expect(response.status).toBe(499);
    expect(logged).toEqual([]);
  });

  test("waitFor resolves when nothing aborts", async () => {
    expect(await waitFor(new AbortController().signal, "fine", 1)).toBe("fine");
  });
});
