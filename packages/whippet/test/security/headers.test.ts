/**
 * Security headers by default (decision 0202): the option resolver, and the headers on every kind of response
 * the plugin produces, including the ones answered before routing.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Elysia } from "elysia";
import { whippet, type WhippetOptions } from "../../src/elysia";
import { claimPrerendered, offerPrerendered } from "../../src/prerender/serve";
import type { Context } from "../../src/index";
import { securityHeaders, type ContentSecurityPolicy } from "../../src/server/headers";

const DEFAULTS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "cross-origin-opener-policy": "same-origin",
};

describe("securityHeaders", () => {
  test("defaults, and false for all", () => {
    expect(securityHeaders()).toEqual(DEFAULTS);
    expect(securityHeaders({})).toEqual(DEFAULTS);
    expect(securityHeaders(false)).toEqual({});
  });

  test("each header can be changed or turned off on its own", () => {
    expect(
      securityHeaders({
        contentTypeOptions: false,
        referrerPolicy: "no-referrer",
        frameOptions: "DENY",
        crossOriginOpenerPolicy: false,
      }),
    ).toEqual({ "referrer-policy": "no-referrer", "x-frame-options": "DENY" });
    expect(securityHeaders({ referrerPolicy: false, frameOptions: false })).toEqual({
      "x-content-type-options": "nosniff",
      "cross-origin-opener-policy": "same-origin",
    });
  });

  test("the Content Security Policy is off by default and written in order when given", () => {
    expect(Object.keys(securityHeaders())).not.toContain("content-security-policy");
    const csp: ContentSecurityPolicy = {
      directives: { "default-src": ["'self'"], "img-src": ["'self'", "data:"], "upgrade-insecure-requests": [] },
    };
    expect(securityHeaders({ contentSecurityPolicy: csp })["content-security-policy"]).toBe(
      "default-src 'self'; img-src 'self' data:; upgrade-insecure-requests; frame-ancestors 'self'",
    );
  });

  test("frame-ancestors follows frameOptions unless the policy sets it", () => {
    const directives = { "default-src": ["'self'"] };
    expect(securityHeaders({ frameOptions: "DENY", contentSecurityPolicy: { directives } })).toMatchObject({
      "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
    });
    expect(securityHeaders({ frameOptions: false, contentSecurityPolicy: { directives } })).toMatchObject({
      "content-security-policy": "default-src 'self'",
    });
    const own = { ...directives, "frame-ancestors": ["https://partner.example"] };
    expect(securityHeaders({ contentSecurityPolicy: { directives: own } })["content-security-policy"]).toBe(
      "default-src 'self'; frame-ancestors https://partner.example",
    );
  });

  test("report-only uses its own header", () => {
    const headers = securityHeaders({
      contentSecurityPolicy: { directives: { "default-src": ["'self'"] }, reportOnly: true },
    });
    expect(headers["content-security-policy-report-only"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toBeUndefined();
  });

  test("sources that would inject a directive, a policy or a header are refused at startup", () => {
    for (const source of ["'self'; script-src *", "'self', *", "'self' https://x", "a\r\nSet-Cookie: x=1", ""]) {
      expect(() => securityHeaders({ contentSecurityPolicy: { directives: { "default-src": [source] } } })).toThrow(
        "contentSecurityPolicy",
      );
    }
    // Plain JavaScript callers can pass any directive name.
    const directives = JSON.parse('{"default-src; script-src": ["*"]}') as ContentSecurityPolicy["directives"];
    expect(() => securityHeaders({ contentSecurityPolicy: { directives } })).toThrow("is not a directive");
  });
});

describe("security headers through the plugin", () => {
  const dir = mkdtempSync(join(tmpdir(), "whippet-headers-"));
  writeFileSync(join(dir, "robots.txt"), "User-agent: *");
  // These tests read no Context field; see elysia.test.ts.
  const emptyContext = (): Context => Object.create(null) as Context;

  const app = (overrides: Partial<WhippetOptions> = {}) =>
    new Elysia()
      .use(whippet({ secret: "x".repeat(32), context: emptyContext, production: false, public: dir, ...overrides }))
      .get("/", () => "home")
      .get("/framed", () => new Response("ok", { headers: { "x-frame-options": "DENY" } }))
      .get("/boom", () => {
        throw new Error("boom");
      })
      .post("/form", () => "posted");

  const headersOf = (response: Response) => Object.fromEntries(response.headers);

  test("on routes, static files, refusals, errors and 404s", async () => {
    const target = app();
    const requests = [
      new Request("http://localhost/"),
      new Request("http://localhost/robots.txt"),
      new Request("http://localhost/form", { method: "POST", headers: { "sec-fetch-site": "cross-site" } }),
      new Request("http://localhost/boom"),
      new Request("http://localhost/missing"),
    ];
    const statuses: number[] = [];
    for (const request of requests) {
      const response = await target.handle(request);
      statuses.push(response.status);
      expect(headersOf(response)).toMatchObject(DEFAULTS);
    }
    expect(statuses).toEqual([200, 200, 403, 500, 404]);
  });

  test("a response's own header wins", async () => {
    const response = await app().handle(new Request("http://localhost/framed"));
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("securityHeaders: false sends none", async () => {
    const response = await app({ securityHeaders: false }).handle(new Request("http://localhost/"));
    for (const name of Object.keys(DEFAULTS)) expect(response.headers.get(name)).toBeNull();
  });

  test("a Content Security Policy reaches the response", async () => {
    const securityHeaders = { contentSecurityPolicy: { directives: { "default-src": ["'self'"] } } };
    const response = await app({ securityHeaders }).handle(new Request("http://localhost/"));
    expect(response.headers.get("content-security-policy")).toBe("default-src 'self'; frame-ancestors 'self'");
  });
});

describe("prerendered pages through the plugin (decision 0785)", () => {
  const dir = mkdtempSync(join(tmpdir(), "whippet-prerendered-"));
  mkdirSync(join(dir, "about"));
  writeFileSync(join(dir, "about", "index.html"), "<p>prerendered</p>");
  mkdirSync(join(dir, "old"));
  writeFileSync(join(dir, "old", "index.html"), "<p>old</p>");
  // These tests read no Context field; see elysia.test.ts.
  const emptyContext = (): Context => Object.create(null) as Context;
  const create = (production: boolean) =>
    new Elysia()
      .use(
        whippet({
          secret: "x".repeat(32),
          context: emptyContext,
          production,
          routeRules: { "/about": { headers: { "x-section": "about" } }, "/old": { redirect: "/about" } },
        }),
      )
      .get("/about", () => "rendered");

  test("a production plugin takes the offer and answers with its headers and route rules", async () => {
    const settle = offerPrerendered(dir);
    const app = create(true);
    expect(settle()).toBe(true);
    const response = await app.handle(new Request("http://localhost/about"));
    expect(await response.text()).toBe("<p>prerendered</p>");
    expect(Object.fromEntries(response.headers)).toMatchObject({ ...DEFAULTS, "x-section": "about" });
    // A redirect rule added after the build wins over the page written before it.
    const moved = await app.handle(new Request("http://localhost/old"));
    expect([moved.status, moved.headers.get("location")]).toEqual([307, "/about"]);
  });

  test("a development plugin leaves the offer, and a settled offer is gone", async () => {
    const settle = offerPrerendered(dir);
    const app = create(false);
    expect(settle()).toBe(false);
    expect(await (await app.handle(new Request("http://localhost/about"))).text()).toBe("rendered");
    expect(claimPrerendered()).toBeNull();
  });
});
