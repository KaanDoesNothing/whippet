/**
 * Attack requests from the request-surface audit (decision 0795) that found no problem, kept so they stay that way:
 * method confusion and origin variants on the action endpoint, prototype names as actions, traversal forms against
 * `public/` and prerendered pages, and generic production errors.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import { prerenderedFiles } from "../../src/prerender/serve";
import { staticFiles } from "../../src/router/static";
import { firstSnapshot, liveApp, post } from "../live/fixtures";

const request = (path: string, init: RequestInit = {}) => new Request(`http://localhost${path}`, init);
const JSON_TYPE = { "content-type": "application/json" };

describe("the action endpoint", () => {
  test("refuses other sites in every spelling of Origin and Sec-Fetch-Site", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const body = JSON.stringify({ snapshot, bindings: { draft: "x" }, action: "add", args: [] });
    const refused: Record<string, string>[] = [
      { "sec-fetch-site": "same-site" },
      { "sec-fetch-site": "cross-site" },
      { origin: "null" },
      { origin: "http://localhost:8080" },
      { origin: "http://a.localhost" },
      { origin: "http://localhost.evil.test" },
      { origin: "http://localhost", "sec-fetch-site": "cross-site" },
    ];
    for (const headers of refused) {
      const response = await app.handle(
        request("/_whippet", { method: "POST", headers: { ...JSON_TYPE, ...headers }, body }),
      );
      expect([JSON.stringify(headers), response.status]).toEqual([JSON.stringify(headers), 403]);
    }
    // A trailing slash or other case does not reach the endpoint without the check.
    for (const path of ["/_whippet/", "/_WHIPPET", "/_whippet/upload", "/_whippet/events"]) {
      const response = await app.handle(
        request(path, { method: "POST", headers: { ...JSON_TYPE, "sec-fetch-site": "cross-site" }, body }),
      );
      expect([path, response.status]).toEqual([path, 403]);
    }
  });

  test("answers POST only; other methods never run an action", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const body = JSON.stringify({ snapshot, bindings: { draft: "x" }, action: "add", args: [] });
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const response = await app.handle(request("/_whippet", { method, headers: JSON_TYPE, body }));
      expect([method, response.status]).toEqual([method, 404]);
    }
    expect((await app.handle(request(`/_whippet?snapshot=${snapshot}&action=add`))).status).toBe(404);
  });

  test("needs JSON; a form or text/plain post, which other sites can send without a preflight, is refused", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    const message = { snapshot, bindings: { draft: "x" }, action: "add", args: [] };
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "application/jsonp", "application/json5"]) {
      expect((await post(app, message, { headers: { "content-type": type } })).status).toBe(400);
    }
  });

  test("never calls a name from Object.prototype, whatever the casing of the request", async () => {
    const app = liveApp();
    const snapshot = await firstSnapshot(app);
    for (const action of ["__proto__", "constructor", "hasOwnProperty", "valueOf", "toString", "__defineGetter__"]) {
      const response = await post(app, { snapshot, action, args: [] });
      expect([action, response.status]).toEqual([action, 400]);
    }
    const arrayLike = await post(app, { snapshot, bindings: { draft: "x" }, action: "add", args: { length: 0 } });
    expect(arrayLike.status).toBe(422);
  });
});

describe("files from public/ and prerendered pages", () => {
  const dir = mkdtempSync(join(tmpdir(), "whippet-audit-"));
  const pub = join(dir, "public");
  mkdirSync(join(pub, "page"), { recursive: true });
  writeFileSync(join(dir, "secret.txt"), "SECRET");
  writeFileSync(join(pub, "ok.txt"), "ok");
  writeFileSync(join(pub, ".env"), "ENV");
  writeFileSync(join(pub, "page", "index.html"), "<p>page</p>");
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("no traversal form reaches a file outside, a hidden file or a device", async () => {
    const files = staticFiles(pub);
    const pages = prerenderedFiles(pub);
    const attacks = [
      "/..%2fsecret.txt",
      "/%2e%2e/secret.txt",
      "/%2e%2e%2fsecret.txt",
      "/%252e%252e/secret.txt",
      "/..%5csecret.txt",
      "/ok.txt%00",
      "/ok.txt%00.html",
      "/ok.txt::$DATA",
      "/ok.txt.",
      "/ok.txt%20",
      "/.env",
      "/%2eenv",
      "/CON",
      "/NUL",
      "/aux.txt",
      "/C:%5cWindows%5cwin.ini",
      "/%5c%5clocalhost%5cc$%5cWindows%5cwin.ini",
      "/page/..%2f..%2fsecret.txt",
    ];
    for (const path of attacks) {
      expect([path, await files(request(path))]).toEqual([path, null]);
      expect([path, await pages(request(path))]).toEqual([path, null]);
    }
    expect(await (await files(request("/ok.txt")))?.text()).toBe("ok");
    expect(await (await pages(request("/page")))?.text()).toBe("<p>page</p>");
  });
});

describe("production errors", () => {
  test("a server error shows an id, never its message or stack", async () => {
    const logged: unknown[] = [];
    const app = new Elysia()
      .use(
        whippet({
          secret: "s".repeat(32),
          production: true,
          onError: (error) => {
            logged.push(error);
          },
        }),
      )
      .get("/boom", () => {
        throw new Error("db password=hunter2");
      });
    const response = await app.handle(request("/boom"));
    const html = await response.text();
    expect(response.status).toBe(500);
    expect(html).not.toContain("hunter2");
    expect(html).not.toContain("at ");
    expect(html).toMatch(/Error id: <code>[\w-]+<\/code>/);
    expect(logged).toHaveLength(1);
  });
});
