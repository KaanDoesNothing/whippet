/** Response compression (decision 0252): negotiation, which responses are compressed, and the headers they get. */
import { describe, expect, test } from "bun:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import {
  addVary,
  compressBytes,
  compressResponse,
  isCompressible,
  MIN_COMPRESS_SIZE,
  negotiateEncoding,
  type Encoding,
} from "../../src/server/compress";

const PAGE = `<!doctype html><title>x</title>${"<p>Hello, compression.</p>".repeat(200)}`;

function request(acceptEncoding?: string, method = "GET"): Request {
  const headers = acceptEncoding === undefined ? undefined : { "accept-encoding": acceptEncoding };
  return new Request("http://localhost/", headers === undefined ? { method } : { method, headers });
}

function html(
  body: string | null,
  init: { status?: number; statusText?: string; headers?: Record<string, string> } = {},
): Response {
  return new Response(body, { ...init, headers: { "content-type": "text/html; charset=utf-8", ...init.headers } });
}

function decode(data: Uint8Array, encoding: Encoding): string {
  const bytes =
    encoding === "br"
      ? brotliDecompressSync(data)
      : encoding === "gzip"
        ? gunzipSync(data)
        : Bun.zstdDecompressSync(data);
  return new TextDecoder().decode(bytes);
}

describe("negotiateEncoding", () => {
  test("prefers Brotli, then zstd, then gzip among codings with the same quality", () => {
    expect(negotiateEncoding("gzip, deflate, br, zstd")).toBe("br");
    expect(negotiateEncoding("gzip, zstd")).toBe("zstd");
    expect(negotiateEncoding("gzip")).toBe("gzip");
    expect(negotiateEncoding("x-gzip")).toBe("gzip");
  });

  test("follows quality values, refuses q=0 and reads * as every other coding", () => {
    expect(negotiateEncoding("gzip;q=1, br;q=0.5")).toBe("gzip");
    expect(negotiateEncoding("br;q=0, gzip")).toBe("gzip");
    expect(negotiateEncoding("*")).toBe("br");
    expect(negotiateEncoding("*;q=0.5, br;q=0")).toBe("zstd");
    expect(negotiateEncoding("BR ; Q=0.9")).toBe("br");
  });

  test("returns null when nothing usable is accepted", () => {
    expect(negotiateEncoding(null)).toBeNull();
    expect(negotiateEncoding("")).toBeNull();
    expect(negotiateEncoding("identity")).toBeNull();
    expect(negotiateEncoding("deflate")).toBeNull();
    expect(negotiateEncoding("gzip;q=0")).toBeNull();
    expect(negotiateEncoding("gzip;q=abc")).toBeNull();
  });
});

describe("isCompressible", () => {
  test("accepts text formats and refuses binary and streamed ones", () => {
    for (const type of [
      "text/html; charset=utf-8",
      "text/css",
      "text/javascript",
      "application/json",
      "application/problem+json",
      "application/manifest+json",
      "image/svg+xml",
      "application/rss+xml",
      "TEXT/HTML",
    ]) {
      expect([type, isCompressible(type)]).toEqual([type, true]);
    }
    for (const type of [
      "image/png",
      "font/woff2",
      "application/octet-stream",
      "text/event-stream",
      "application/gzip",
    ]) {
      expect([type, isCompressible(type)]).toEqual([type, false]);
    }
    expect(isCompressible(null)).toBe(false);
  });
});

describe("compressBytes", () => {
  test("round-trips through every coding and effort", () => {
    const data = new TextEncoder().encode(PAGE);
    for (const encoding of ["br", "zstd", "gzip"] as const) {
      for (const effort of ["fast", "best"] as const) {
        const compressed = compressBytes(data, encoding, effort);
        expect(compressed.length).toBeLessThan(data.length / 5);
        expect(decode(compressed, encoding)).toBe(PAGE);
      }
    }
  });
});

describe("addVary", () => {
  test("adds Accept-Encoding once and leaves Vary: * alone", () => {
    const headers = new Headers();
    addVary(headers);
    addVary(headers);
    expect(headers.get("vary")).toBe("Accept-Encoding");
    const cookie = new Headers({ vary: "Cookie" });
    addVary(cookie);
    expect(cookie.get("vary")).toBe("Cookie, Accept-Encoding");
    const star = new Headers({ vary: "*" });
    addVary(star);
    expect(star.get("vary")).toBe("*");
  });
});

describe("compressResponse", () => {
  test("compresses a large HTML response with the negotiated coding", async () => {
    for (const encoding of ["br", "zstd", "gzip"] as const) {
      const response = await compressResponse(request(encoding), html(PAGE, { status: 201 }));
      expect(response.status).toBe(201);
      expect(response.headers.get("content-encoding")).toBe(encoding);
      expect(response.headers.get("vary")).toBe("Accept-Encoding");
      expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(decode(new Uint8Array(await response.arrayBuffer()), encoding)).toBe(PAGE);
    }
  });

  test("says Vary but sends the body as it is when the client accepts no coding", async () => {
    const response = await compressResponse(request(), html(PAGE));
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(await response.text()).toBe(PAGE);
  });

  test("leaves small, binary, encoded, ranged, no-transform and empty responses alone", async () => {
    const small = "<p>hi</p>";
    const cases: Response[] = [
      html(small),
      new Response(PAGE, { headers: { "content-type": "image/png" } }),
      html(PAGE, { headers: { "content-encoding": "gzip" } }),
      html(PAGE, { status: 206, headers: { "content-range": "bytes 0-9/100" } }),
      html(PAGE, { headers: { "cache-control": "public, no-transform" } }),
      html(PAGE, { headers: { "content-length": "10" } }),
      html(null, { status: 204 }),
      html(null, { status: 304 }),
      new Response(PAGE),
    ];
    for (const response of cases) {
      const before = response.headers.get("content-encoding");
      const after = await compressResponse(request("br"), response);
      expect(after.headers.get("content-encoding")).toBe(before);
    }
    const unchanged = await compressResponse(request("br"), html(small));
    expect(unchanged.headers.get("vary")).toBeNull();
    expect(await unchanged.text()).toBe(small);
    expect(small.length).toBeLessThan(MIN_COMPRESS_SIZE);
  });

  test("makes a strong ETag weak and drops Content-Length", async () => {
    const response = await compressResponse(
      request("gzip"),
      html(PAGE, { headers: { etag: '"abc"', "content-length": String(PAGE.length) } }),
    );
    expect(response.headers.get("etag")).toBe('W/"abc"');
    expect(response.headers.get("content-length")).not.toBe(String(PAGE.length));
    const weak = await compressResponse(request("gzip"), html(PAGE, { headers: { etag: 'W/"abc"' } }));
    expect(weak.headers.get("etag")).toBe('W/"abc"');
  });

  test("answers HEAD with the headers a GET gets and no body", async () => {
    const response = await compressResponse(request("br", "HEAD"), html(PAGE));
    expect(response.headers.get("content-encoding")).toBe("br");
    expect(await response.text()).toBe("");
  });

  test("keeps other headers and the status text", async () => {
    const response = await compressResponse(
      request("br"),
      html(PAGE, { status: 404, statusText: "Nope", headers: { "set-cookie": "a=1", "x-frame-options": "DENY" } }),
    );
    expect(response.status).toBe(404);
    expect(response.statusText).toBe("Nope");
    expect(response.headers.get("set-cookie")).toBe("a=1");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
});
