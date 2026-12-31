/**
 * Regression tests for the findings of the request-surface audit (decisions 0795 to 0799). Each test fails
 * without its fix.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { t } from "elysia";
import { configureForms } from "../../src/forms/config";
import { inFormScope } from "../../src/forms/flash";
import { defineForm } from "../../src/forms/index";
import { fetchData, withFetchScope, type FetchScope } from "../../src/server/fetch";

const scope = (overrides: Partial<FetchScope> = {}): FetchScope => ({
  request: new Request("http://site.test/page"),
  dispatch: (request) => Promise.resolve(Response.json({ path: new URL(request.url).pathname })),
  origins: [],
  apiBase: undefined,
  clientOnly: false,
  ...overrides,
});

describe("server-side fetch lines and redirects (0796)", () => {
  test("a listed origin cannot redirect the server to an origin that is not listed", async () => {
    let internalHits = 0;
    const internal = Bun.serve({
      port: 0,
      fetch: () => {
        internalHits += 1;
        return Response.json({ secret: "metadata" });
      },
    });
    const self = { port: 0 };
    const listed = Bun.serve({
      port: 0,
      fetch: (request: Request) => {
        const path = new URL(request.url).pathname;
        if (path === "/hop") return Response.redirect(`http://127.0.0.1:${String(self.port)}/ok`, 302);
        if (path === "/ok") return Response.json({ auth: request.headers.get("authorization") });
        if (path === "/away") return Response.redirect(`http://localhost:${String(self.port)}/ok`, 307);
        if (path === "/loop") return Response.redirect(`http://127.0.0.1:${String(self.port)}/loop`, 302);
        return Response.redirect(`http://127.0.0.1:${String(internal.port)}/latest/meta-data`, 302);
      },
    });
    self.port = listed.port ?? 0;
    try {
      const origin = `http://127.0.0.1:${String(listed.port)}`;
      const other = `http://localhost:${String(listed.port)}`;
      const results = await withFetchScope(scope({ origins: [origin, other] }), async () => ({
        internal: await fetchData({ id: "c", name: "a", url: () => `${origin}/redirect` }),
        hop: await fetchData({
          id: "c",
          name: "b",
          url: () => `${origin}/hop`,
          options: () => ({ headers: { authorization: "Bearer k" } }),
        }),
        away: await fetchData({
          id: "c",
          name: "c",
          url: () => `${origin}/away`,
          options: () => ({ headers: { authorization: "Bearer k" } }),
        }),
        loop: await fetchData({ id: "c", name: "d", url: () => `${origin}/loop` }),
      }));
      expect(internalHits).toBe(0);
      expect(results.internal.data).toBeNull();
      expect(results.internal.error?.message).toContain("not in the fetch origins");
      // A redirect within the listed origins still works; credentials stay on the origin they were set for.
      expect(results.hop.data).toEqual({ auth: "Bearer k" });
      expect(results.away.data).toEqual({ auth: null });
      expect(results.loop.error?.message).toContain("More than 5 redirects");
    } finally {
      await listed.stop(true);
      await internal.stop(true);
    }
  });

  test("a redirect to the origin named by the request's Host header does not leave the process", async () => {
    let hits = 0;
    const target = Bun.serve({
      port: 0,
      fetch: () => {
        hits += 1;
        return Response.json("internal");
      },
    });
    const listed = Bun.serve({
      port: 0,
      fetch: () => Response.redirect(`http://127.0.0.1:${String(target.port)}/`, 302),
    });
    try {
      // The attacker sends `Host: 127.0.0.1:<port>`, so the page's own origin is the internal service.
      const own = `http://127.0.0.1:${String(target.port)}`;
      const result = await withFetchScope(
        scope({ request: new Request(`${own}/page`), origins: [`http://localhost:${String(listed.port)}`] }),
        () => fetchData({ id: "c", name: "a", url: () => `http://localhost:${String(listed.port)}/x` }),
      );
      expect(hits).toBe(0);
      expect(result.error?.message).toContain("not in the fetch origins");
    } finally {
      await listed.stop(true);
      await target.stop(true);
    }
  });
});

describe("the refused-post cookie (0797)", () => {
  beforeAll(() => {
    configureForms({
      secret: "test-only-secret-of-at-least-32-bytes",
      production: false,
      identity: () => "guest",
      root: process.cwd(),
      publicDir: null,
      uploads: undefined,
    });
  });
  const contact = defineForm(t.Object({ name: t.String() }), { name: "contact" });

  test("a `;` in the path cannot add attributes to its Set-Cookie header", async () => {
    const response = await contact.retry({ values: { name: "x" } }, "/contact;Domain=example.test;SameSite=None");
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("Path=/contact%3BDomain=example.test%3BSameSite=None;");
    expect(cookie).not.toMatch(/;\s*Domain=/i);
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).not.toMatch(/;\s*SameSite=None/i);

    // Reading it back on a page whose own path has a `;` clears it the same way.
    const headers = new Headers();
    const value = cookie.split(";")[0] ?? "";
    const request = new Request("http://x/contact;Domain=example.test", { headers: { cookie: value } });
    await inFormScope(request, headers, () => contact.submitted());
    const cleared = headers.get("set-cookie") ?? "";
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).not.toMatch(/;\s*Domain=/i);
  });
});
