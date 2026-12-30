/**
 * Compression and caching through the Elysia plugin (decisions 0252 and 0253): pages and route responses are
 * compressed with the security headers kept, `public/` files get ETags and 304s, and `http` turns both off or
 * sets `Cache-Control`.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";

const root = mkdtempSync(join(tmpdir(), "whippet-http-"));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
mkdirSync(join(root, "public"));
const CSS = ".card { color: red; }\n".repeat(200);
writeFileSync(join(root, "public", "site.css"), CSS);
const PAGE = `<!doctype html><title>Big</title>${"<p>Hello.</p>".repeat(300)}`;

// These tests read no Context field. The assertion keeps them type-checking whatever fields an application adds.
const emptyContext = (): Context => Object.create(null) as Context;

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia()
    .use(
      whippet({
        secret: "x".repeat(32),
        context: emptyContext,
        identity: () => "guest",
        production: false,
        root,
        public: "public",
        ...overrides,
      }),
    )
    .get("/big", () => new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8" } }))
    .get("/data", () => Response.json({ rows: Array.from({ length: 200 }, (_, id) => ({ id, name: "row" })) }));
}

const server = app();
const get = (path: string, headers: Record<string, string> = {}) =>
  server.handle(new Request(`http://localhost${path}`, { headers }));

describe("compression through the plugin", () => {
  test("compresses an HTML response and keeps the security headers", async () => {
    const response = await get("/big", { "accept-encoding": "gzip, deflate, br, zstd" });
    expect(response.headers.get("content-encoding")).toBe("br");
    expect(response.headers.get("vary")).toContain("Accept-Encoding");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(brotliDecompressSync(new Uint8Array(await response.arrayBuffer())).toString()).toBe(PAGE);
  });

  test("compresses JSON responses", async () => {
    const response = await get("/data", { "accept-encoding": "gzip" });
    expect(response.headers.get("content-encoding")).toBe("gzip");
  });

  test("sends plain bodies to clients that accept no coding", async () => {
    const response = await get("/big");
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(await response.text()).toBe(PAGE);
  });

  test("http: { compress: false } turns it off", async () => {
    const off = app({ http: { compress: false } });
    const response = await off.handle(new Request("http://localhost/big", { headers: { "accept-encoding": "br" } }));
    expect(response.headers.get("content-encoding")).toBeNull();
    const file = await off.handle(new Request("http://localhost/site.css", { headers: { "accept-encoding": "br" } }));
    expect(file.headers.get("content-encoding")).toBeNull();
  });
});

describe("public/ caching", () => {
  test("files carry an ETag, Last-Modified and Cache-Control: no-cache, and revalidate with 304", async () => {
    const first = await get("/site.css", { "accept-encoding": "br" });
    expect(first.status).toBe(200);
    expect(first.headers.get("content-encoding")).toBe("br");
    expect(first.headers.get("cache-control")).toBe("no-cache");
    expect(first.headers.get("last-modified")).not.toBeNull();
    const etag = first.headers.get("etag") ?? "";
    expect(etag).toStartWith('W/"');
    const again = await get("/site.css", { "if-none-match": etag });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
  });

  test("http.publicCacheControl sets Cache-Control", async () => {
    const custom = app({ http: { publicCacheControl: "public, max-age=3600" } });
    const response = await custom.handle(new Request("http://localhost/site.css"));
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
  });
});
