/**
 * The body limit of server routes (decision 0480), with and without `Content-Length`, and `pattern` in a route's
 * params schema (decision 0481).
 */
import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";

// Inside the package, so the routes resolve `elysia` as the app would.
const dir = mkdtempSync(join(import.meta.dir, ".body-limit-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const src = (file: string) => JSON.stringify(pathToFileURL(join(import.meta.dir, "../../src", file)).href);
const files: Record<string, string> = {
  "app/api/echo.ts": `export const POST = ({ body }) => ({ body });`,
  "app/api/big.ts": `import { defineRoute } from ${src("router/api-route.ts")};
export const POST = defineRoute({ maxBody: "8kb", handler: ({ body }) => ({ size: String(body).length }) });`,
  "app/api/ip.ts": `export const POST = ({ request, body }) => ({ same: request.headers.get("x-id"), body });`,
  "app/api/keys/[key].ts": `import { t } from "elysia";
import { defineRoute } from ${src("router/api-route.ts")};
export const GET = defineRoute({
  params: t.Object({ key: t.String({ pattern: "^[0-9a-f-]{36}\\\\.png$" }) }),
  handler: ({ params }) => ({ key: params.key }),
});`,
  // The mistake behind 0459 item 5: in a plain string "\\w" is "w", so the pattern refuses every real key.
  "app/api/lost/[key].ts": `import { t } from "elysia";
import { defineRoute } from ${src("router/api-route.ts")};
export const GET = defineRoute({
  params: t.Object({ key: t.String({ pattern: "^[\\w-]+\\.png$" }) }),
  handler: ({ params }) => ({ key: params.key }),
});`,
};
for (const [path, content] of Object.entries(files)) {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), content);
}

const app = new Elysia().use(
  whippet({
    secret: "x".repeat(32),
    context: () => Object.create(null) as Context,
    production: false,
    root: dir,
    api: "app/api",
    http: { maxBody: "2kb" },
    uploads: { maxFileSize: "2kb", maxRequestSize: "4kb" },
  }),
);

/** A body without `Content-Length`, as a chunked upload arrives. */
function chunked(text: string, chunk = 512): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(at, at + chunk));
      at += chunk;
    },
  });
}

const post = (path: string, body: BodyInit, type: string, headers: Record<string, string> = {}) =>
  app.handle(
    new Request(`http://localhost${path}`, { method: "POST", body, headers: { "content-type": type, ...headers } }),
  );

describe("the body limit of server routes", () => {
  test("a JSON body within the limit is parsed, with or without Content-Length", async () => {
    const json = JSON.stringify({ name: "Ada" });
    const sized = await post("/api/echo", json, "application/json", { "content-length": String(json.length) });
    expect(await sized.json()).toEqual({ body: { name: "Ada" } });
    const streamed = await post("/api/echo", chunked(json), "application/json");
    expect(streamed.status).toBe(200);
    expect(await streamed.json()).toEqual({ body: { name: "Ada" } });
  });

  test("a declared length over http.maxBody is 413 before the body is read", async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const response = await post("/api/echo", body, "application/json", { "content-length": "999999" });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ status: 413, error: "The request body is too large." });
    expect(pulled).toBeLessThanOrEqual(1);
  });

  test("a chunked body is read only up to the limit", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1024;
        controller.enqueue(new Uint8Array(1024).fill(32));
      },
    });
    const response = await post("/api/echo", endless, "application/json");
    expect(response.status).toBe(413);
    expect(sent).toBeLessThan(8 * 1024);
  });

  test("text bodies keep being strings, and other text types too", async () => {
    const plain = await post("/api/echo", chunked("hello"), "text/plain");
    expect(await plain.json()).toEqual({ body: "hello" });
    const csv = await post("/api/echo", "a,b", "text/csv");
    expect(await csv.json()).toEqual({ body: "a,b" });
  });

  test("form posts use uploads.maxRequestSize", async () => {
    const form = new URLSearchParams({ note: "x".repeat(3000) });
    const within = await post("/api/echo", chunked(form.toString()), "application/x-www-form-urlencoded");
    expect(within.status).toBe(200);
    expect(await within.json()).toEqual({ body: { note: "x".repeat(3000) } });
    const over = new URLSearchParams({ note: "x".repeat(5000) });
    expect((await post("/api/echo", chunked(over.toString()), "application/x-www-form-urlencoded")).status).toBe(413);
  });

  test("defineRoute({ maxBody }) sets a route's own limit", async () => {
    const text = "y".repeat(6000);
    expect(await (await post("/api/big", chunked(text), "text/plain")).json()).toEqual({ size: 6000 });
    expect((await post("/api/big", chunked("y".repeat(9000)), "text/plain")).status).toBe(413);
    expect((await post("/api/echo", chunked(text), "text/plain")).status).toBe(413);
  });

  test("the handler gets the request the server received", async () => {
    const response = await post("/api/ip", chunked('{"a":1}'), "application/json", { "x-id": "42" });
    expect(await response.json()).toEqual({ same: "42", body: { a: 1 } });
  });
});

describe("a pattern in a server route's params schema", () => {
  test("a matching value reaches the handler and others are 404", async () => {
    const key = "4f1c0e2a-1111-2222-3333-444455556666.png";
    const found = await app.handle(new Request(`http://localhost/api/keys/${key}`));
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({ key });
    expect((await app.handle(new Request("http://localhost/api/keys/nope.png"))).status).toBe(404);
  });
});

describe("a params schema that refuses a request", () => {
  test("is a 404, and development says why, without the value", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const response = await app.handle(new Request("http://localhost/api/lost/4f1c0e2a-secret.png"));
      expect(response.status).toBe(404);
      const message = String(warn.mock.calls[0]?.[0]);
      expect(message).toContain("GET /api/lost/:key: the params schema refused the request (/key: Expected string");
      expect(message).toContain("'^[w-]+.png$'");
      expect(message).not.toContain("secret");
    } finally {
      warn.mockRestore();
    }
  });
});
