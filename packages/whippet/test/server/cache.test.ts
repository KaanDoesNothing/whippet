/**
 * File responses with caching (decision 0253) and the precompressed variants `whippet build` writes (decision
 * 0254): ETag, Last-Modified, 304s, Cache-Control and variant selection.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { precompressDir } from "../../src/cli/precompress";
import { fileEtag, fileResponse, isNotModified, MAX_DYNAMIC_COMPRESS_SIZE } from "../../src/server/cache";

const dir = mkdtempSync(join(tmpdir(), "whippet-cache-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const CSS = `.card { color: red; }\n`.repeat(100);
const cssFile = join(dir, "app.css");
writeFileSync(cssFile, CSS);
const tiny = join(dir, "tiny.css");
writeFileSync(tiny, "a{}");
const png = join(dir, "pixel.png");
writeFileSync(png, new Uint8Array(2048));

function get(headers: Record<string, string> = {}, method = "GET"): Request {
  return new Request("http://localhost/app.css", { method, headers });
}

describe("fileResponse", () => {
  test("sends ETag, Last-Modified, Cache-Control, Vary and the type", async () => {
    const response = await fileResponse(get(), cssFile, { cacheControl: "no-cache" });
    expect(response.status).toBe(200);
    expect(response.headers.get("etag")).toMatch(/^W\/"[0-9a-f]+-[0-9a-z]+"$/);
    expect(response.headers.get("last-modified")).toMatch(/GMT$/);
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(response.headers.get("content-type")).toStartWith("text/css");
    expect(await response.text()).toBe(CSS);
  });

  test("answers 304 for a matching If-None-Match, weakly compared, and for If-Modified-Since", async () => {
    const etag = (await fileResponse(get(), cssFile)).headers.get("etag") ?? "";
    for (const header of [etag, etag.slice(2), `"other", ${etag}`, "*"]) {
      const response = await fileResponse(get({ "if-none-match": header }), cssFile, { cacheControl: "no-cache" });
      expect([header, response.status]).toEqual([header, 304]);
      expect(response.headers.get("etag")).toBe(etag);
      expect(response.headers.get("cache-control")).toBe("no-cache");
      expect(await response.text()).toBe("");
    }
    expect((await fileResponse(get({ "if-none-match": '"other"' }), cssFile)).status).toBe(200);
    const later = new Date(Date.now() + 60_000).toUTCString();
    expect((await fileResponse(get({ "if-modified-since": later }), cssFile)).status).toBe(304);
    expect((await fileResponse(get({ "if-modified-since": "Thu, 01 Jan 1970 00:00:00 GMT" }), cssFile)).status).toBe(
      200,
    );
    expect((await fileResponse(get({ "if-modified-since": "garbage" }), cssFile)).status).toBe(200);
    // If-None-Match decides when both are present.
    expect((await fileResponse(get({ "if-none-match": '"other"', "if-modified-since": later }), cssFile)).status).toBe(
      200,
    );
  });

  test("the ETag changes with the content", async () => {
    const file = join(dir, "changing.txt");
    writeFileSync(file, "one");
    utimesSync(file, 1000, 1000);
    const first = await fileEtag(file, { size: 3, mtimeMs: 1_000_000 });
    writeFileSync(file, "two");
    utimesSync(file, 2000, 2000);
    expect(await fileEtag(file, { size: 3, mtimeMs: 2_000_000 })).not.toBe(first);
  });

  test("compresses text on the fly when there is no variant", async () => {
    const response = await fileResponse(get({ "accept-encoding": "gzip" }), cssFile);
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(gunzipSync(new Uint8Array(await response.arrayBuffer())).toString()).toBe(CSS);
  });

  test("leaves small, binary and ranged requests uncompressed, and honours compress: false", async () => {
    const small = await fileResponse(get({ "accept-encoding": "br" }), tiny);
    expect(small.headers.get("content-encoding")).toBeNull();
    expect(small.headers.get("vary")).toBeNull();
    const image = await fileResponse(get({ "accept-encoding": "br" }), png);
    expect(image.headers.get("content-encoding")).toBeNull();
    const ranged = await fileResponse(get({ "accept-encoding": "br", range: "bytes=0-9" }), cssFile);
    expect(ranged.headers.get("content-encoding")).toBeNull();
    const off = await fileResponse(get({ "accept-encoding": "br" }), cssFile, { compress: false });
    expect(off.headers.get("content-encoding")).toBeNull();
    expect(off.headers.get("vary")).toBeNull();
  });

  test("HEAD gets the headers and no body", async () => {
    const plain = await fileResponse(get({}, "HEAD"), cssFile);
    expect(plain.headers.get("content-length")).toBe(String(CSS.length));
    expect(await plain.text()).toBe("");
    const encoded = await fileResponse(get({ "accept-encoding": "br" }, "HEAD"), cssFile);
    expect(encoded.headers.get("content-encoding")).toBe("br");
    expect(await encoded.text()).toBe("");
  });

  test("isNotModified only applies to GET and HEAD", () => {
    const post = new Request("http://localhost/", { method: "POST", headers: { "if-none-match": "*" } });
    expect(isNotModified(post, 'W/"a"', 0)).toBe(false);
  });

  test("the size limit for compressing per request is 1 MiB", () => {
    expect(MAX_DYNAMIC_COMPRESS_SIZE).toBe(1024 * 1024);
  });
});

describe("precompressed variants", () => {
  const site = join(dir, "site");
  mkdirSync(join(site, "docs"), { recursive: true });
  const page = join(site, "docs", "index.html");
  const html = `<!doctype html>${"<p>Prerendered.</p>".repeat(300)}`;
  writeFileSync(page, html);
  writeFileSync(join(site, "small.txt"), "hi");
  writeFileSync(join(site, "logo.png"), new Uint8Array(4096));
  writeFileSync(join(site, "noise.js"), crypto.getRandomValues(new Uint8Array(4096)));

  test("precompressDir writes smaller .br, .zst and .gz siblings of text files only", async () => {
    expect(await precompressDir(site)).toBe(1);
    for (const suffix of [".br", ".zst", ".gz"]) {
      expect(await Bun.file(page + suffix).exists()).toBe(true);
      expect(Bun.file(page + suffix).size).toBeLessThan(html.length);
    }
    expect(await Bun.file(join(site, "small.txt.br")).exists()).toBe(false);
    expect(await Bun.file(join(site, "logo.png.br")).exists()).toBe(false);
    // Random bytes do not compress, so no variant is written.
    expect(await Bun.file(join(site, "noise.js.gz")).exists()).toBe(false);
    // Running again skips the variants themselves.
    expect(await precompressDir(site)).toBe(1);
    expect(await Bun.file(page + ".br.br").exists()).toBe(false);
    expect(await precompressDir(join(dir, "missing"))).toBe(0);
  });

  test("fileResponse sends the variant the client accepts", async () => {
    const request = new Request("http://localhost/docs", { headers: { "accept-encoding": "gzip" } });
    const response = await fileResponse(request, page, { contentType: "text/html; charset=utf-8" });
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const body = new Uint8Array(await response.arrayBuffer());
    expect(body.length).toBe(Bun.file(`${page}.gz`).size);
    expect(gunzipSync(body).toString()).toBe(html);
  });

  test("a variant older than its file is ignored, and so is a link", async () => {
    const stale = join(site, "stale.html");
    writeFileSync(stale, html);
    writeFileSync(`${stale}.gz`, "not gzip");
    utimesSync(`${stale}.gz`, 1000, 1000);
    const request = new Request("http://localhost/", { headers: { "accept-encoding": "gzip" } });
    const response = await fileResponse(request, stale);
    expect(gunzipSync(new Uint8Array(await response.arrayBuffer())).toString()).toBe(html);

    const linked = join(site, "linked.html");
    writeFileSync(linked, html);
    const outside = join(dir, "outside.gz");
    writeFileSync(outside, "secret");
    try {
      symlinkSync(outside, `${linked}.gz`);
    } catch {
      return; // Creating links needs extra rights on Windows; the check is covered where it can run.
    }
    const viaLink = await fileResponse(
      new Request("http://localhost/", { headers: { "accept-encoding": "gzip" } }),
      linked,
    );
    expect(gunzipSync(new Uint8Array(await viaLink.arrayBuffer())).toString()).toBe(html);
  });
});
