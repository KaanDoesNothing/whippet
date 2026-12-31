/**
 * Request cancellation through a real server (decision 0825): a client that disconnects mid-request aborts the
 * request's `ctx.signal` in a load, a deferred load of a streamed page, a server route and a same-origin `fetch`
 * line's own request; a slow Postgres query stops; nothing is logged as an error; spans say `whippet.cancelled`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "../../src/data/index";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { setPipeline, type FinishedSpan } from "../../src/telemetry/tracer";
import { db, postgresUrl } from "./pg";
import { events, seen } from "./probe";

const SECRET = "x".repeat(32);
// Inside the project, where the .whip loader compiles files.
const root = mkdtempSync(join(import.meta.dir, ".project-"));
const emptyContext = (): Context => Object.create(null) as Context;

function file(path: string, text: string): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
}

file(
  "app/pages/_layout.whip",
  `html
  head
    @whippetHead
  body
    @children
`,
);
file(
  "app/pages/load.whip",
  `@import { waitFor } from "../../../probe"

@route
  load value = waitFor(ctx.signal, "load", 3000)

p {value}
`,
);
file(
  "app/pages/deferred.whip",
  `@import { waitFor } from "../../../probe"

@route
  load late = defer(waitFor(ctx.signal, "deferred", 3000))

h1 Shell
@await late
  p {late}
@pending
  p Waiting
`,
);
file(
  "app/pages/complete.whip",
  `@import { waitFor } from "../../../probe"

@route
  load quick = defer(waitFor(ctx.signal, "quick", 30))
  load orphan = defer(waitFor(ctx.signal, "orphan", 3000))

@await quick
  p {quick}
@pending
  p Waiting
`,
);
file(
  "app/pages/fetching.whip",
  `@client
  fetch inner: string = "/api/inner"

@if inner.error
  p.error {inner.error.message}
@else
  p {inner.data}
`,
);
file(
  "app/pages/query.whip",
  `@import { sleepQuery } from "../../../pg"

@route
  load slept = defer(sleepQuery(ctx.signal))

h1 Query
@await slept
  p {slept}
@pending
  p Waiting
`,
);
file(
  "app/api/wait.ts",
  `import { waitFor } from "../../../probe";
export const GET = ({ ctx }: { ctx: { signal: AbortSignal } }) => waitFor(ctx.signal, "api", 3000);
`,
);
file(
  "app/api/inner.ts",
  `import { waitFor } from "../../../probe";
export const GET = ({ ctx }: { ctx: { signal: AbortSignal } }) => waitFor(ctx.signal, "inner", 3000);
`,
);

/** Everything logged and every error the plugin reported. */
const logged: string[] = [];
let ended: FinishedSpan[] = [];

const app = new Elysia().use(
  whippet({
    secret: SECRET,
    context: emptyContext,
    identity: () => "guest",
    production: true,
    root,
    pages: "app/pages",
    api: "app/api",
    onError: (error) => void logged.push(`onError ${String(error)}`),
    logging: {
      channels: {
        memory: {
          driver: "custom",
          write: (record) => {
            if (record.level === "error" || record.level === "warn") logged.push(`${record.level} ${record.message}`);
          },
        },
      },
    },
  }),
);
let origin = "";

beforeAll(() => {
  app.listen({ port: 0, hostname: "127.0.0.1" });
  origin = `http://127.0.0.1:${String(app.server?.port)}`;
});

afterAll(async () => {
  await app.stop(true);
  await db?.close();
  rmSync(root, { recursive: true, force: true });
});

afterEach(() => {
  setPipeline(null);
});

function reset(): void {
  events.length = 0;
  logged.length = 0;
  ended = [];
  setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
}

/** Requests `path` and disconnects after `ms`, before any answer. */
async function leaveAfter(path: string, ms: number): Promise<void> {
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort();
  }, ms);
  await expect(fetch(origin + path, { signal: controller.signal })).rejects.toThrow();
}

/** Requests a streamed page, reads its first piece (the shell), then disconnects. */
async function leaveAfterShell(path: string): Promise<string> {
  const controller = new AbortController();
  const response = await fetch(origin + path, { signal: controller.signal });
  const reader = response.body?.getReader();
  const first = await reader?.read();
  controller.abort();
  return new TextDecoder().decode(first?.value);
}

describe("a client that disconnects", () => {
  test("aborts a load's signal with an AbortError; nothing is logged and the load span says cancelled", async () => {
    reset();
    await leaveAfter("/load", 100);
    expect(await seen("abort load")).toBe("abort load: AbortError The client disconnected.");
    await Bun.sleep(50);
    expect(events).not.toContain("done load");
    expect(logged).toEqual([]);
    const load = ended.find((span) => span.name === "load");
    expect(load?.attributes["whippet.cancelled"]).toBe(true);
    expect(load?.status.code).not.toBe(2);
  });

  test("stops a streamed page's deferred load once it read the shell", async () => {
    reset();
    const shell = await leaveAfterShell("/deferred");
    expect(shell).toContain("<h1>Shell</h1>");
    expect(shell).toContain("<p>Waiting</p>");
    expect(await seen("abort deferred")).toBe("abort deferred: AbortError The client disconnected.");
    await Bun.sleep(50);
    expect(events).not.toContain("done deferred");
    expect(logged).toEqual([]);
  });

  test("aborts a server route's signal; no error is logged", async () => {
    reset();
    await leaveAfter("/api/wait", 100);
    expect(await seen("abort api")).toBe("abort api: AbortError The client disconnected.");
    await Bun.sleep(50);
    expect(logged).toEqual([]);
  });

  test("stops a same-origin fetch line: the in-process request's own signal aborts too", async () => {
    reset();
    await leaveAfter("/fetching", 100);
    expect(await seen("abort inner")).toBe("abort inner: AbortError The client disconnected.");
    await Bun.sleep(50);
    expect(events).not.toContain("done inner");
    expect(logged).toEqual([]);
  });
});

describe("a streamed page that completes", () => {
  test("aborts a deferred load no block awaits, with the reason that the page is complete", async () => {
    reset();
    const text = await (await fetch(origin + "/complete")).text();
    expect(text).toContain("<p>quick</p>");
    expect(await seen("abort orphan")).toBe("abort orphan: AbortError The page is complete.");
    expect(events).toContain("done quick");
    expect(logged).toEqual([]);
  });
});

describe("a client that keeps reading", () => {
  test("gets every page whole and no signal aborts", async () => {
    reset();
    const text = await (await fetch(origin + "/deferred")).text();
    expect(text).toContain("<p>deferred</p>");
    expect(events).toEqual(["start deferred", "done deferred"]);
    expect(logged).toEqual([]);
  }, 10_000);
});

const skipPostgres = postgresUrl === "";
describe(skipPostgres ? "postgres (skipped: set WHIPPET_TEST_POSTGRES_URL)" : "postgres", () => {
  test.skipIf(skipPostgres)(
    "cancels a slow query of a deferred load on the server",
    async () => {
      reset();
      await leaveAfterShell("/query");
      const ended = await seen("abort query", 4000);
      expect(ended).toBe("abort query: AbortError The client disconnected.");
      // The server stopped the statement: no pg_sleep is running any more.
      const active = await db?.query<{ count: string | number }>(
        sql`SELECT count(*) AS count FROM pg_stat_activity WHERE query LIKE 'SELECT pg_sleep%' AND state = 'active'`,
      );
      expect(Number(active?.[0]?.count)).toBe(0);
      expect(events).not.toContain("done query");
      expect(logged).toEqual([]);
    },
    10_000,
  );
});
