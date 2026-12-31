/**
 * Thrown values with a `code` of their own (decision 0840): Elysia takes a thrown value's `code` as its error code,
 * so a `DOMException` (numeric `code`), a Node-style error (`"ECONNREFUSED"`) or a `SQLiteError` (`"SQLITE_ERROR"`)
 * once escaped the plugin's error handling. They are server errors like any other: logged with an id, answered with
 * the error page or the generic JSON, while Elysia's own 404, validation and parse errors keep their answers.
 */
import { Database } from "bun:sqlite";
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { Elysia, status, t } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { GENERIC_MESSAGE } from "../../src/router/error-page";

const root = mkdtempSync(join(import.meta.dir, ".project-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
const write = (path: string, text: string): void => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
};

write(
  "app/pages/error.whip",
  `@props
  status: number
  message: string
  id: string

h1 Error {status}
p.message {message}
p.id {id}
`,
);
write("app/pages/index.whip", "p Home\n");
write(
  "app/pages/timeout.whip",
  `@route
  load value = Promise.reject(new DOMException("The load took too long.", "TimeoutError"))

p {value}
`,
);
write(
  "app/pages/aborted.whip",
  `@route
  load value = Promise.reject(new DOMException("The client disconnected.", "AbortError"))

p {value}
`,
);
write(
  "app/api/dom.ts",
  `export function GET() {
  throw new DOMException("The string did not match the expected pattern.", "SyntaxError");
}
`,
);
write(
  "app/api/refused.ts",
  `export function GET() {
  throw Object.assign(new Error("db connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });
}
`,
);
write(
  "app/api/numeric.ts",
  `export function GET() {
  throw Object.assign(new Error("db said 1205"), { code: 1205 });
}
`,
);
write(
  "app/api/sqlite.ts",
  `import { Database } from "bun:sqlite";

export function GET() {
  new Database(":memory:").query("SELECT * FROM missing").all();
}
`,
);

const logged: [unknown, string][] = [];
beforeEach(() => {
  logged.length = 0;
});

function app(production: boolean) {
  return new Elysia()
    .use(
      whippet({
        secret: "x".repeat(32),
        context: (): Context => Object.create(null) as Context,
        identity: () => "guest",
        production,
        root,
        pages: "app/pages",
        api: "app/api",
        onError: (error, id) => void logged.push([error, id]),
      }),
    )
    .get("/own/dom", () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    })
    .get("/own/sqlite", () => new Database(":memory:").query("SELECT * FROM missing").all())
    .get("/own/teapot", () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- Elysia's own way to stop with a status.
      throw status(418, "short and stout");
    })
    .post("/own/validated", ({ body }) => body, { body: t.Object({ n: t.Number() }) });
}

const production = app(true);
const development = app(false);

/** The id an error page shows in its `p.id`. */
const pageId = (html: string): string => /<p class="id">([^<]*)<\/p>/.exec(html)?.[1] ?? "";

describe("a page whose load throws a DOMException", () => {
  test("in production: the app's error page with the generic message and an id, and a log record", async () => {
    const response = await production.handle(new Request("http://localhost/timeout"));
    expect(response.status).toBe(500);
    const html = await response.text();
    expect(html).toContain("Error 500");
    expect(html).toContain(GENERIC_MESSAGE);
    expect(html).not.toContain("too long");
    expect(logged).toHaveLength(1);
    expect(logged[0]?.[0]).toBeInstanceOf(DOMException);
    expect(pageId(html)).toBe(logged[0]?.[1] ?? "none");
  });

  test("in development: the error page with the error's own message", async () => {
    const response = await development.handle(new Request("http://localhost/timeout"));
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("TimeoutError: The load took too long.");
    expect(logged).toHaveLength(1);
  });

  test("an app's own AbortError with the client still there is a logged 500", async () => {
    const response = await production.handle(new Request("http://localhost/aborted"));
    expect(response.status).toBe(500);
    expect(logged).toHaveLength(1);
  });

  test("an AbortError while the client is gone is still the silent 499", async () => {
    const client = new AbortController();
    client.abort();
    const response = await production.handle(new Request("http://localhost/aborted", { signal: client.signal }));
    expect(response.status).toBe(499);
    expect(logged).toEqual([]);
  });
});

describe("a server route that throws a value with a code of its own", () => {
  for (const [path, kind] of [
    ["/api/dom", "a DOMException (numeric code)"],
    ["/api/refused", 'an Error with code "ECONNREFUSED"'],
    ["/api/numeric", "an Error with a numeric code"],
    ["/api/sqlite", "a SQLiteError"],
  ] as const) {
    test(`${kind}: the generic JSON with an id, and a log record`, async () => {
      const response = await production.handle(new Request(`http://localhost${path}`));
      expect(response.status).toBe(500);
      // The JSON of a server error is always this shape (decision 0213).
      const body = (await response.json()) as { status: number; error: string; id: string };
      expect(body.error).toBe(GENERIC_MESSAGE);
      expect(body.id).toMatch(/^[\da-f-]{36}$/);
      expect(logged).toHaveLength(1);
      expect(logged[0]?.[1]).toBe(body.id);
    });
  }
});

describe("an Elysia route of the app's own", () => {
  test("a DOMException: the built-in error page with an id in production, and a log record", async () => {
    const response = await production.handle(new Request("http://localhost/own/dom"));
    expect(response.status).toBe(500);
    const html = await response.text();
    expect(html).not.toContain("timed out");
    expect(logged).toHaveLength(1);
    expect(html).toContain(logged[0]?.[1] ?? "none");
  });

  test("a SQLiteError: a logged server error", async () => {
    const response = await production.handle(new Request("http://localhost/own/sqlite"));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("missing");
    expect(logged).toHaveLength(1);
  });

  test("a thrown status() keeps its status and is not logged", async () => {
    const response = await production.handle(new Request("http://localhost/own/teapot"));
    expect(response.status).toBe(418);
    expect(await response.text()).toBe("short and stout");
    expect(logged).toEqual([]);
  });

  test("a validation error keeps Elysia's 422", async () => {
    const response = await production.handle(
      new Request("http://localhost/own/validated", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ n: "one" }),
      }),
    );
    expect(response.status).toBe(422);
    expect(logged).toEqual([]);
  });

  test("a body that does not parse keeps Elysia's 400", async () => {
    const response = await production.handle(
      new Request("http://localhost/own/validated", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      }),
    );
    expect(response.status).toBe(400);
    expect(logged).toEqual([]);
  });
});

describe("not found", () => {
  test("a page that does not exist is the 404 page", async () => {
    const response = await production.handle(new Request("http://localhost/nowhere"));
    expect(response.status).toBe(404);
    expect(logged).toEqual([]);
  });

  test("a server route that does not exist is the JSON 404", async () => {
    const response = await production.handle(new Request("http://localhost/api/nowhere"));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ status: 404, error: "Not found" });
    expect(logged).toEqual([]);
  });
});
