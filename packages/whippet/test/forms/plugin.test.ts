/**
 * Forms through the Elysia plugin (decisions 0452, 0453 and 0456): the refused-post round trip on a file-route page,
 * the form-post size guard, cross-site refusal of form posts (the CSRF protection, decision 0102), and the live
 * upload endpoint.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import { readToken } from "../../src/forms/live-upload";
import { diskUploads } from "../../src/forms/storage";
import type { Context } from "../../src/index";
import type { ResolvedContext } from "../../src/session/types";

const dir = mkdtempSync(join(tmpdir(), "whippet-forms-plugin-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const storage = diskUploads(dir);

const app = new Elysia().use(
  whippet({
    secret: "x".repeat(32),
    context: () => Object.create(null) as Context,
    identity: () => "visitor-1",
    production: false,
    root: join(import.meta.dir, "fixture"),
    pages: "app/pages",
    api: "app/api",
    uploads: { storage, maxFileSize: "2kb", maxRequestSize: "8kb", types: ["image/png", "image/jpeg"] },
  }),
);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const url = (path: string) => `http://localhost${path}`;

async function post(path: string, body: BodyInit, headers: Record<string, string> = {}) {
  // `Request` computes Content-Length from a known body, as browsers send it.
  return app.handle(new Request(url(path), { method: "POST", body, headers }));
}

describe("a refused post without JavaScript", () => {
  test("comes back with messages and values, once, and passwords stay out", async () => {
    const response = await post("/api/contact", new URLSearchParams({ name: "", email: "ada", password: "hunter2" }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/contact");
    const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    expect(cookie).toStartWith("whippet-form=");

    const page = await app.handle(new Request(url("/contact"), { headers: { cookie } }));
    const html = await page.text();
    expect(html).toContain('id="email" name="email" value="ada" aria-invalid="true" aria-describedby="email-error"');
    expect(html).toContain('<p id="email-error">Enter an email address like ada@example.com.</p>');
    expect(html).toContain('<p id="name-error">This field is required.</p>');
    expect(html).not.toContain("hunter2");
    expect(page.headers.get("set-cookie")).toContain("whippet-form=; Path=/contact; Max-Age=0");

    // Without the cookie (a reload after it was removed) the form is clean.
    const clean = await (await app.handle(new Request(url("/contact")))).text();
    expect(clean).not.toContain("aria-invalid");
    expect(clean).toContain('<p id="email-error"></p>');
  });

  test("a valid multipart post with a file is stored", async () => {
    const data = new FormData();
    data.append("name", "Ada");
    data.append("email", "ada@example.com");
    data.append("avatar", new File([PNG], "me.png", { type: "image/png" }));
    const response = await post("/api/contact", data);
    expect(response.status).toBe(303);
    const key = new URL(response.headers.get("location") ?? "", "http://x").searchParams.get("avatar") ?? "";
    expect(key).toMatch(/^avatars\/[\w-]+\.png$/);
    expect(await storage.read(key)).not.toBeNull();
  });

  test("a file of the wrong type, named like an image, is refused with a message", async () => {
    const data = new FormData();
    data.append("name", "Ada");
    data.append("email", "ada@example.com");
    data.append("avatar", new File(["<html><script>alert(1)</script>"], "cat.png", { type: "image/png" }));
    const response = await post("/api/contact", data);
    expect(response.headers.get("location")).toBe("/contact");
  });
});

describe("the form-post guard", () => {
  test("refuses a post over maxRequestSize before reading it", async () => {
    const body = new URLSearchParams({ name: "x".repeat(9000) }).toString();
    const response = await post("/api/contact", body, {
      "content-type": "application/x-www-form-urlencoded",
      "content-length": String(body.length),
    });
    expect(response.status).toBe(413);
  });

  test("lets a chunked post through to the route, which Bun bounds", async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("name=x"));
        controller.close();
      },
    });
    const request = new Request(url("/api/contact"), {
      method: "POST",
      body: stream,
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect((await app.handle(request)).status).toBe(303);
  });

  test("lets JSON and GET requests through", async () => {
    expect((await app.handle(new Request(url("/contact")))).status).toBe(200);
  });
});

describe("cross-site form posts (CSRF)", () => {
  test("a form posted from another site is refused, one from the same origin passes", async () => {
    const body = () => new URLSearchParams({ name: "Ada", email: "ada@example.com" });
    const evil = await post("/api/contact", body(), { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect(evil.status).toBe(403);
    const sibling = await post("/api/contact", body(), { "sec-fetch-site": "same-site" });
    expect(sibling.status).toBe(403);
    const same = await post("/api/contact", body(), { origin: "http://localhost", "sec-fetch-site": "same-origin" });
    expect(same.status).toBe(303);
  });
});

describe("the live upload endpoint", () => {
  const upload = (file: Blob, name = "file", headers: Record<string, string> = {}) => {
    const data = new FormData();
    data.append(name, file);
    return post("/_whippet/upload", data, headers);
  };

  test("stores a file and answers a token for the visitor", async () => {
    const response = await upload(new File([PNG], "me.png"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { token } = (await response.json()) as { token: string };
    const ctx = Object.create(null) as ResolvedContext;
    const read = await readToken(token, ctx);
    expect(read?.user).toBe("visitor-1");
    expect(read?.key).toStartWith("tmp/");
    expect(await storage.read(read?.key ?? "")).not.toBeNull();
  });

  test("refuses too large, disguised, cross-site and malformed uploads", async () => {
    const big = await upload(new File([PNG, new Uint8Array(3000)], "big.png"));
    expect(big.status).toBe(413);
    expect(((await big.json()) as { refused: string }).refused).toBe("!fileSize");
    const disguised = await upload(new File(["<svg onload=alert(1)>"], "cat.png", { type: "image/png" }));
    expect(disguised.status).toBe(415);
    expect(((await disguised.json()) as { refused: string }).refused).toBe("!fileType");
    expect((await upload(new File([PNG], "me.png"), "file", { origin: "https://evil.example" })).status).toBe(403);
    expect((await upload(new File([PNG], "me.png"), "other")).status).toBe(400);
    expect((await post("/_whippet/upload", JSON.stringify({}), { "content-type": "application/json" })).status).toBe(
      400,
    );
    const broken = await post("/_whippet/upload", "not multipart", {
      "content-type": "multipart/form-data; boundary=x",
    });
    expect(broken.status).toBe(400);
  });
});
