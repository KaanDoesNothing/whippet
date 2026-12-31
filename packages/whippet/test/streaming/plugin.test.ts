/**
 * Streamed pages through the Elysia plugin (decisions 0740 to 0742): the shell first, each `@await` block's content
 * later in the same response, errors without a broken stream, compression piece by piece, the same stream for
 * smooth navigation, whole pages for crawlers, prerendering and cached routes, and `Link` headers for the head.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";

const SECRET = "x".repeat(32);
/** What the apps logged: failed deferred loads are logged, not shown. */
const records: { readonly message: string }[] = [];
const ROOT = join(import.meta.dir, "fixtures");
// These tests read no Context field; the assertion keeps them type-checking whatever fields an application adds.
const emptyContext = (): Context => Object.create(null) as Context;

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      production: true,
      root: ROOT,
      pages: "app/pages",
      live: { buildId: "test-build" },
      onError: () => undefined,
      logging: { channels: { memory: { driver: "custom", write: (record) => void records.push(record) } } },
      ...overrides,
    }),
  );
}

/** Reads a body piece by piece, with the time each piece arrived since `start`. */
async function pieces(response: Response, start: number): Promise<{ text: string; at: number }[]> {
  const out: { text: string; at: number }[] = [];
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  if (reader === undefined) return out;
  for (;;) {
    const next = await reader.read();
    if (next.done) return out;
    out.push({ text: decoder.decode(next.value, { stream: true }), at: performance.now() - start });
  }
}

const server = app();

describe("a page with deferred loads", () => {
  test("sends the shell with the pending content before the slow load finishes", async () => {
    const start = performance.now();
    const response = await server.handle(new Request("http://localhost/"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const all = await pieces(response, start);
    const first = all[0];
    expect(first?.text).toContain("<h1>Dashboard</h1>");
    expect(first?.text).toContain('<p class="loading">Loading posts…</p>');
    expect(first?.text).toContain("<footer>Footer</footer>");
    expect(first?.text).toMatch(/<script async src="\/_whippet\/stream\/[0-9a-f]+\.js"><\/script>/);
    expect(first?.text).not.toContain("<li>First</li>");
    // The shell left well before the 150 ms load; the posts came after it.
    expect(first?.at ?? Infinity).toBeLessThan(120);
    const text = all.map((piece) => piece.text).join("");
    expect(text).toContain('<template data-w-chunk="1"><ul><li>First</li><li>Second</li></ul></template><!--w:c-->');
    expect(text.indexOf("<!--w:d:1-->")).toBeLessThan(text.indexOf('<template data-w-chunk="1">'));
    expect(text.trimEnd().endsWith("</body></html>")).toBe(true);
    expect(all.length).toBeGreaterThan(2);
  });

  test("a failed load shows its @catch branch, or a plain message, and the stream goes on", async () => {
    const text = await (await server.handle(new Request("http://localhost/"))).text();
    expect(text).toContain('<p class="failed">Stats are unavailable: the slow service is down</p>');
    expect(text).toContain('<p role="alert" data-w-defer-error>This part of the page could not be loaded.</p>');
    expect(text).toContain("<li>Second</li>");
    expect(records.some((record) => record.message === "deferred content failed")).toBe(true);
  });

  test("content inside deferred content waits until its markers have been sent", async () => {
    const text = await (await server.handle(new Request("http://localhost/nested"))).text();
    const outer = text.indexOf('<template data-w-chunk="1">');
    const inner = text.indexOf('<template data-w-chunk="2">');
    expect(outer).toBeGreaterThan(-1);
    expect(inner).toBeGreaterThan(outer);
    expect(text).toContain("<!--w:d:2--><p>Loading inner…</p><!--/w:d:2-->");
    expect(text).toContain('<template data-w-chunk="2"><p>inner</p></template>');
  });

  test("compresses piece by piece, so the shell can be read before the end", async () => {
    const start = performance.now();
    const response = await server.handle(new Request("http://localhost/", { headers: { "accept-encoding": "gzip" } }));
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("vary")).toContain("Accept-Encoding");
    const reader = response.body?.getReader();
    const first = await reader?.read();
    expect(performance.now() - start).toBeLessThan(120);
    const bytes: Uint8Array[] = first?.value === undefined ? [] : [first.value];
    for (;;) {
      const next = await reader?.read();
      if (next === undefined || next.done) break;
      bytes.push(next.value);
    }
    const whole = new Uint8Array(bytes.reduce((size, part) => size + part.length, 0));
    let at = 0;
    for (const part of bytes) {
      whole.set(part, at);
      at += part.length;
    }
    const html = new TextDecoder().decode(gunzipSync(whole));
    expect(html).toContain("<li>First</li>");
    expect(html.trimEnd().endsWith("</html>")).toBe(true);
  });

  test("smooth navigation gets the same stream, its shell ending in the comment navigation waits for", async () => {
    const start = performance.now();
    const response = await server.handle(new Request("http://localhost/", { headers: { "x-whippet-navigate": "1" } }));
    const all = await pieces(response, start);
    const first = all[0]?.text ?? "";
    expect(first.endsWith("<!--w:s-->")).toBe(true);
    expect(response.headers.get("x-whippet-stream")).toBe("1");
    expect(first).toContain('<p class="loading">Loading posts…</p>');
    expect(all[0]?.at ?? Infinity).toBeLessThan(120);
    const text = all.map((piece) => piece.text).join("");
    // Once, after the shell and before every chunk.
    expect(text.split("<!--w:s-->").length).toBe(2);
    expect(text.indexOf("<!--w:s-->")).toBeLessThan(text.indexOf("<template data-w-chunk"));
  });

  for (const [name, headers] of [
    ["a crawler", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }],
    ["prerendering", { "x-whippet-prerender": "1" }],
  ] as const) {
    test(`${name} gets the whole page, with every block in place`, async () => {
      const text = await (await server.handle(new Request("http://localhost/", { headers }))).text();
      expect(text).toContain("<ul><li>First</li><li>Second</li></ul>");
      expect(text).not.toContain("Loading posts");
      expect(text).not.toContain("data-w-chunk");
      expect(text).not.toContain("/_whippet/stream/");
    });
  }

  test("a page with a cache rule is rendered whole and cached whole", async () => {
    const cached = app({ routeRules: { "/": { swr: 60 } } });
    const text = await (await cached.handle(new Request("http://localhost/"))).text();
    expect(text).toContain("<ul><li>First</li><li>Second</li></ul>");
    expect(text).not.toContain("data-w-chunk");
  });

  test("`http: { stream: false }` turns streaming off", async () => {
    const off = app({ http: { stream: false } });
    const text = await (await off.handle(new Request("http://localhost/"))).text();
    expect(text).toContain("<ul><li>First</li><li>Second</li></ul>");
    expect(text).not.toContain("/_whippet/stream/");
  });

  test("a page without deferred loads is sent whole, without the stream script", async () => {
    const response = await server.handle(new Request("http://localhost/plain"));
    const text = await response.text();
    expect(text).toContain("<p>The answer is 42.</p>");
    expect(text).not.toContain("/_whippet/stream/");
  });

  test("the stream script is served from its hashed URL, cached for good", async () => {
    const text = await (await server.handle(new Request("http://localhost/"))).text();
    const url = /src="(\/_whippet\/stream\/[0-9a-f]+\.js)"/.exec(text)?.[1] ?? "";
    const response = await server.handle(new Request(`http://localhost${url}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    const code = await response.text();
    expect(code).toContain("data-w-chunk");
    expect(code.trim().endsWith("(document);")).toBe(true);
    const head = await server.handle(new Request(`http://localhost${url}`, { method: "HEAD" }));
    expect(head.status).toBe(200);
    const post = await server.handle(new Request(`http://localhost${url}`, { method: "POST" }));
    expect(post.status).not.toBe(200);
  });
});
