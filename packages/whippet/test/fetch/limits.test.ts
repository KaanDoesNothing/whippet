/**
 * Time and size limits of server-side `fetch` lines (decision 0816): a slow or huge answer, from another origin or
 * from the app itself, ends in the line's `error` instead of holding the page render or the server's memory.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { timeoutMs } from "../../src/client/fetch-shared";
import { DEFAULT_FETCH_MAX_SIZE, fetchLimits } from "../../src/fetch-config";
import { parseDuration } from "../../src/session/duration";
import { fetchData, withFetchScope, type FetchScope } from "../../src/server/fetch";

let server: ReturnType<typeof Bun.serve>;
let origin = "";

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname;
      if (path === "/slow") {
        await Bun.sleep(3000);
        return Response.json("late");
      }
      if (path === "/big") return Response.json("x".repeat(4000));
      if (path === "/stream") {
        // No Content-Length: the limit must count the bytes as they arrive.
        const chunk = new TextEncoder().encode("x".repeat(1000));
        let sent = 0;
        return new Response(
          new ReadableStream({
            pull(controller) {
              sent += 1;
              if (sent === 1) controller.enqueue(new TextEncoder().encode('"'));
              else if (sent < 100) controller.enqueue(chunk);
              else {
                controller.enqueue(new TextEncoder().encode('"'));
                controller.close();
              }
            },
          }),
          { headers: { "content-type": "application/json" } },
        );
      }
      if (path === "/stall") {
        // The headers arrive at once; the body never finishes.
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("["));
            },
          }),
          { headers: { "content-type": "application/json" } },
        );
      }
      return Response.json({ ok: true });
    },
  });
  origin = `http://127.0.0.1:${String(server.port)}`;
});

afterAll(async () => {
  await server.stop(true);
});

const scope = (overrides: Partial<FetchScope> = {}): FetchScope => ({
  request: new Request("http://site.test/page"),
  dispatch: (request) => Promise.resolve(Response.json({ path: new URL(request.url).pathname })),
  origins: [origin],
  apiBase: undefined,
  clientOnly: false,
  ...overrides,
});

const line = (name: string, url: string, options?: Record<string, unknown>) =>
  fetchData({ id: "c", name, url: () => url, ...(options === undefined ? {} : { options: () => options }) });

describe("server-side fetch limits (0816)", () => {
  test("the config's limits, with defaults of ten seconds and 5 MiB", () => {
    expect(fetchLimits(undefined)).toEqual({ timeout: 10_000, maxSize: DEFAULT_FETCH_MAX_SIZE });
    expect(DEFAULT_FETCH_MAX_SIZE).toBe(5 * 1024 * 1024);
    expect(fetchLimits({ timeout: "30s", maxSize: "1mb" })).toEqual({ timeout: 30_000, maxSize: 1024 * 1024 });
    expect(fetchLimits({ timeout: 2, maxSize: 100 })).toEqual({ timeout: 2000, maxSize: 100 });
    expect(() => fetchLimits({ timeout: 0 })).toThrow("whippet: fetch.timeout: 0 is not a duration.");
    expect(() => fetchLimits({ maxSize: "lots" as never })).toThrow('whippet: fetch.maxSize: "lots" is not a size.');
    expect(timeoutMs(undefined)).toBeUndefined();
    expect(timeoutMs("2m")).toBe(120_000);
    expect(timeoutMs(-1)).toBeNull();
    expect(timeoutMs({})).toBeNull();
  });

  test("a line's timeout reads durations exactly as the config's parseDuration does", () => {
    // timeoutMs keeps its own copy of the grammar so the browser bundle stays small; this keeps the two equal.
    const samples: unknown[] = [
      1,
      30,
      0,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER,
      Number.NaN,
      Infinity,
      "30s",
      "2m",
      "8h",
      "7d",
      "1w",
      "0s",
      "1x",
      "30",
      "s",
      " 30s",
      "30s ",
      "1.5s",
      "-1s",
      "1234567890s",
      "999999999w",
      "30S",
      "",
      null,
      true,
      {},
    ];
    for (const value of samples) {
      let expected: number | null;
      try {
        expected = parseDuration(value as number | string, "timeout") * 1000;
      } catch {
        expected = null;
      }
      expect(timeoutMs(value)).toBe(expected);
    }
  });

  test("a slow answer from another origin is an error once the time limit passes", async () => {
    const started = performance.now();
    const result = await withFetchScope(scope({ timeout: 300 }), () => line("a", `${origin}/slow`));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.data).toBeNull();
    expect(result.error).toEqual({ status: 0, message: `No answer from ${origin} within 0.3 s (fetch.timeout).` });
  });

  test("a body that never finishes is cut off by the same limit", async () => {
    const result = await withFetchScope(scope({ timeout: 300 }), () => line("a", `${origin}/stall`));
    expect(result.error?.message).toContain("within 0.3 s");
  });

  test("the line's own timeout wins over the config's", async () => {
    const results = await withFetchScope(scope({ timeout: 60_000 }), async () => ({
      own: await line("a", `${origin}/slow`, { timeout: 1 }),
      bad: await line("b", `${origin}/fast`, { timeout: "soon" }),
      fine: await line("c", `${origin}/fast`, { timeout: "5s" }),
    }));
    expect(results.own.error?.message).toContain("within 1 s");
    expect(results.bad.error?.message).toBe('"soon" is not a duration for `timeout`.');
    expect(results.fine.data).toEqual({ ok: true });
  });

  test("an in-process call that hangs is bounded too", async () => {
    const hanging = scope({ timeout: 200, dispatch: () => new Promise<Response>(() => undefined) });
    const result = await withFetchScope(hanging, () => line("a", "/api/never"));
    expect(result.error?.message).toBe("No answer from http://site.test within 0.2 s (fetch.timeout).");
  });

  test("an answer over the size limit is an error, by Content-Length or by counting", async () => {
    const results = await withFetchScope(scope({ maxSize: 2048 }), async () => ({
      big: await line("a", `${origin}/big`),
      stream: await line("b", `${origin}/stream`),
      small: await line("c", `${origin}/fast`),
    }));
    expect(results.big.error).toEqual({ status: 0, message: "The answer is larger than 2 KB (fetch.maxSize)." });
    expect(results.stream.error?.message).toContain("fetch.maxSize");
    expect(results.small.data).toEqual({ ok: true });
  });

  test("the default size limit lets a large page of data through", async () => {
    const result = await withFetchScope(scope(), () => line("a", `${origin}/stream`));
    expect(typeof result.data).toBe("string");
    expect((result.data as string).length).toBe(98_000);
  });
});
