/**
 * Route rule patterns, merging and checks (decisions 0410 to 0414), and their prerender settings.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileRouteRules } from "../../src/rules/config";
import {
  answerCached,
  corsHeaders,
  isPersonalRequest,
  matchRule,
  redirectTarget,
  rulesHook,
} from "../../src/rules/handle";
import { bySpecificity, compilePattern, matchesPattern, restOf } from "../../src/rules/match";
import { configPrerenders, prerenderRules } from "../../src/rules/prerender";
import { memoryDriver } from "../../src/storage/memory";
import { createStorage } from "../../src/storage/storage";

describe("patterns", () => {
  test("exact, single-segment and rest patterns", () => {
    const rest = compilePattern("/blog/**");
    expect(matchesPattern(rest, "/blog")).toBe(true);
    expect(matchesPattern(rest, "/blog/a/b")).toBe(true);
    expect(matchesPattern(rest, "/blogs")).toBe(false);
    const one = compilePattern("/users/:id/edit");
    expect(matchesPattern(one, "/users/7/edit")).toBe(true);
    expect(matchesPattern(one, "/users/7")).toBe(false);
    expect(matchesPattern(compilePattern("/about"), "/about/")).toBe(true);
    expect(restOf(rest, "/blog/a//b")).toBe("/a/b");
    expect(restOf(rest, "/blog")).toBe("");
    expect(() => compilePattern("blog")).toThrow('must start with "/"');
    expect(() => compilePattern("/a/**/b")).toThrow("only as its last segment");
  });

  test("specificity: literal segments, then no rest, then fewer stars", () => {
    const sorted = ["/a/*", "/**", "/a/b", "/a/**", "/*/b"].map(compilePattern).sort(bySpecificity);
    expect(sorted.map((pattern) => pattern.source)).toEqual(["/**", "/a/**", "/*/b", "/a/*", "/a/b"]);
  });
});

describe("compileRouteRules", () => {
  test("merges matching rules, the most specific last", () => {
    const table = compileRouteRules({
      "/**": { headers: { "x-all": "1", "x-over": "all" } },
      "/blog/**": { swr: "10m", headers: { "X-Over": "blog" }, cors: true },
      "/blog/draft": { cache: false, cors: false },
      "/feed": { isr: true },
      "/stats": { cache: { maxAge: 5, swr: false, varies: ["accept-language"], ignoreCookies: ["_ga"] } },
    });
    const blog = table.match("/blog/post");
    expect(blog.headers).toEqual({ "x-all": "1", "x-over": "blog" });
    expect(blog.cache).toMatchObject({ maxAge: 600, swr: true });
    expect(blog.cors?.origin).toBe("*");
    const draft = table.match("/blog/draft");
    expect(draft.cache).toBeNull();
    expect(draft.cors).toBeNull();
    expect(table.match("/feed").cache?.maxAge).toBeNull();
    expect(table.match("/stats").cache).toEqual({
      maxAge: 5,
      swr: false,
      staleMaxAge: null,
      varies: ["accept-language"],
      ignoreCookies: ["_ga"],
    });
    expect(table.match("/other").cache).toBeUndefined();
    expect(compileRouteRules(undefined).empty).toBe(true);
  });

  test("render: client, with ssr: false as its alias, and a narrower render: server (decision 0506)", () => {
    const table = compileRouteRules({
      "/app/**": { ssr: false },
      "/app/public": { render: "server" },
      "/dash/**": { render: "client", ssr: false },
    });
    expect(table.match("/app/x").render).toBe("client");
    expect(table.match("/app/public").render).toBe("server");
    expect(table.match("/dash").render).toBe("client");
    expect(table.match("/other").render).toBeUndefined();
  });

  test("refuses what it cannot use, naming the pattern", () => {
    const bad =
      (rules: unknown): (() => unknown) =>
      () =>
        compileRouteRules(rules);
    expect(bad([])).toThrow("must be an object of patterns");
    expect(bad({ "/a": null })).toThrow('routeRules["/a"]: must be an object');
    // `ssr` is Nuxt's name for `render` (decision 0506); both at once must agree.
    expect(bad({ "/a": { ssr: "no" } })).toThrow("`ssr` must be true or false");
    expect(bad({ "/a": { render: "browser" } })).toThrow('`render` must be "server" or "client"');
    expect(bad({ "/a": { ssr: true, render: "client" } })).toThrow("`ssr` and `render` disagree");
    expect(bad({ "/a": { swrr: 1 } })).toThrow("unknown setting `swrr`");
    expect(bad({ "/a": { redirect: 1 } })).toThrow("`redirect` must be a path");
    expect(bad({ "/a": { redirect: { to: "/b", status: 200 } } })).toThrow("301, 302, 303, 307 or 308");
    expect(bad({ "/a": { headers: { a: 1 } } })).toThrow("`headers.a` must be a string");
    expect(bad({ "/a": { headers: [] } })).toThrow("`headers` must be an object");
    expect(bad({ "/a": { cors: "yes" } })).toThrow("`cors` must be true");
    expect(bad({ "/a": { cors: { credentials: true } } })).toThrow("needs a list of origins");
    expect(bad({ "/a": { cors: { credentials: "x", origin: ["o"] } } })).toThrow("must be true or false");
    expect(bad({ "/a": { cors: { origin: "o" } } })).toThrow("`cors.origin` must be an array");
    expect(bad({ "/a": { cache: 5 } })).toThrow("`cache` must be false or an object");
    expect(bad({ "/a": { cache: { swr: "x" } } })).toThrow("`cache.swr` must be true or false");
    expect(bad({ "/a": { swr: [] } })).toThrow("`swr` must be seconds");
    expect(bad({ "/a": { swr: "1x" } })).toThrow("is not a duration");
    expect(bad({ "/a": { prerender: "yes" } })).toThrow("`prerender` must be true or false");
  });
});

describe("request handling", () => {
  const table = compileRouteRules({
    "/old/**": { redirect: "/**" },
    "/keep": { redirect: { to: "/kept?x=1", status: 308 } },
    "/blog/**": { headers: { "x-blog": "1" } },
    "/api/**": { cors: { origin: ["https://a.example"], exposeHeaders: ["x-total"], allowHeaders: ["content-type"] } },
  });

  test("redirect targets never leave the site", () => {
    const rule = table.match("/old/x").redirect;
    if (rule === undefined) throw new Error("no redirect");
    expect(redirectTarget(rule, new URL("http://x/old//evil.example/path"))).toBe("/evil.example/path");
    expect(redirectTarget(rule, new URL("http://x/old"))).toBe("/");
    const keep = table.match("/keep").redirect;
    if (keep === undefined) throw new Error("no redirect");
    expect(redirectTarget(keep, new URL("http://x/keep?y=2"))).toBe("/kept?x=1");
  });

  test("the hook adds headers, answers preflights, and leaves other paths alone", () => {
    const headers: Record<string, unknown> = {};
    expect(rulesHook(table, new Request("http://x/blog/a"), headers)).toBeNull();
    expect(headers).toEqual({ "x-blog": "1" });
    const preflight = rulesHook(
      table,
      new Request("http://x/api/a", {
        method: "OPTIONS",
        headers: { origin: "https://a.example", "access-control-request-method": "PUT" },
      }),
      {},
    );
    expect(preflight?.headers.get("access-control-allow-headers")).toBe("content-type");
    expect(preflight?.headers.get("access-control-allow-methods")).toContain("PUT");
    const other = rulesHook(
      table,
      new Request("http://x/api/a", {
        method: "OPTIONS",
        headers: { origin: "https://b.example", "access-control-request-method": "PUT" },
      }),
      {},
    );
    expect(other?.headers.get("access-control-allow-origin")).toBeNull();
    const cors = table.match("/api/a").cors;
    if (!cors) throw new Error("no cors");
    expect(corsHeaders(cors, new Request("http://x/", { headers: { origin: "https://a.example" } }))).toEqual({
      "access-control-allow-origin": "https://a.example",
      vary: "Origin",
      "access-control-expose-headers": "x-total",
    });
    expect(rulesHook(table, new Request("http://x/old/a"), {})?.status).toBe(307);
  });

  test("with i18n, rules match the path without its locale too", () => {
    const strip = (path: string) => path.replace(/^\/de(?=\/|$)/, "") || "/";
    expect(matchRule(table, "/de/blog/a", strip).headers).toEqual({ "x-blog": "1" });
    expect(matchRule(table, "/blog/a", strip).headers).toEqual({ "x-blog": "1" });
  });

  test("personal requests: Authorization, or a cookie not ignored", () => {
    expect(isPersonalRequest(new Request("http://x/"), [])).toBe(false);
    expect(isPersonalRequest(new Request("http://x/", { headers: { cookie: "_ga=1; _gid=2" } }), ["_ga", "_gid"])).toBe(
      false,
    );
    expect(isPersonalRequest(new Request("http://x/", { headers: { cookie: "_ga=1; s=2" } }), ["_ga"])).toBe(true);
    expect(isPersonalRequest(new Request("http://x/", { headers: { authorization: "x" } }), [])).toBe(true);
  });

  test("answerCached: other methods, non-HTML types, cookies written during the request", async () => {
    const store = createStorage({ "": memoryDriver() });
    const cache = { maxAge: 60, swr: true, staleMaxAge: null, varies: [], ignoreCookies: [] };
    const options = { store, buildId: "b", wroteCookie: () => false };
    let n = 0;
    const html = () =>
      Promise.resolve(new Response(`<p>${String(++n)}</p>`, { headers: { "content-type": "text/html" } }));
    const post = await answerCached(cache, new Request("http://x/", { method: "POST" }), html, options);
    expect(post.headers.get("x-whippet-cache")).toBeNull();
    const text = () => Promise.resolve(new Response("plain"));
    expect((await answerCached(cache, new Request("http://x/t"), text, options)).headers.get("x-whippet-cache")).toBe(
      "BYPASS",
    );
    const wrote = { ...options, wroteCookie: () => true };
    expect((await answerCached(cache, new Request("http://x/c"), html, wrote)).headers.get("x-whippet-cache")).toBe(
      "BYPASS",
    );
    const head = await answerCached(cache, new Request("http://x/h", { method: "HEAD" }), html, options);
    expect(head.headers.get("x-whippet-cache")).toBe("MISS");
    expect((await answerCached(cache, new Request("http://x/h"), html, options)).headers.get("x-whippet-cache")).toBe(
      "MISS",
    );
    // Another build never serves this build's pages.
    const other = await answerCached(cache, new Request("http://x/h"), html, { ...options, buildId: "c" });
    expect(other.headers.get("x-whippet-cache")).toBe("MISS");
    expect(await answerCached(null, new Request("http://x/"), text, options)).toBeInstanceOf(Response);
  });

  test("answerCached keys on the host when asked, so a forged Host never fills another host's entry (0817)", async () => {
    const store = createStorage({ "": memoryDriver() });
    const cache = { maxAge: 60, swr: true, staleMaxAge: null, varies: [], ignoreCookies: [] };
    const page = (request: Request) => () =>
      Promise.resolve(
        new Response(`<p>${new URL(request.url).host}</p>`, { headers: { "content-type": "text/html" } }),
      );
    const get = async (url: string, byHost: boolean) => {
      const request = new Request(url);
      const response = await answerCached(cache, request, page(request), {
        store,
        buildId: "b",
        wroteCookie: () => false,
        byHost,
      });
      return { state: response.headers.get("x-whippet-cache"), body: await response.text() };
    };
    expect(await get("http://evil.test/p", true)).toEqual({ state: "MISS", body: "<p>evil.test</p>" });
    expect(await get("http://site.test/p", true)).toEqual({ state: "MISS", body: "<p>site.test</p>" });
    expect(await get("http://site.test/p", true)).toEqual({ state: "HIT", body: "<p>site.test</p>" });
    // With `site.url` set the host is left out: pages no longer depend on it.
    expect((await get("http://a.test/q", false)).state).toBe("MISS");
    expect(await get("http://b.test/q", false)).toEqual({ state: "HIT", body: "<p>a.test</p>" });
  });
});

describe("prerender rules", () => {
  test("decide by path, exact paths, and crawl exclusions", () => {
    const rules = prerenderRules({
      routeRules: {
        "/docs/**": { prerender: true },
        "/docs/draft": { prerender: false },
        "/blog/hello": { prerender: true },
        "/admin/**": { prerender: false },
        "/x/*": { prerender: false },
      },
    });
    expect(rules.any).toBe(true);
    expect(rules.decide("/docs/intro")).toBe(true);
    expect(rules.decide("/docs/draft")).toBe(false);
    expect(rules.decide("/other")).toBeUndefined();
    expect(rules.paths).toEqual(["/blog/hello"]);
    expect(rules.exclude).toEqual(["/admin", "/admin/*", "/docs/draft"]);
    expect(prerenderRules(null).any).toBe(false);
  });

  test("configPrerenders reads the project's config", async () => {
    const root = mkdtempSync(join(tmpdir(), "whippet-rules-"));
    try {
      expect(await configPrerenders(root)).toBe(false);
      writeFileSync(
        join(root, "whippet.config.ts"),
        'export default { secret: "", routeRules: { "/a": { prerender: true } } };\n',
      );
      expect(await configPrerenders(root)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
