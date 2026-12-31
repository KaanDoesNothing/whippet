/**
 * The small parts of `fetch` lines and SPA builds (decisions 0503 to 0508): shared URL and payload rules, the
 * `fetch` config, `connect-src`, the server fetch outside and inside a page, SPA shells and the `--spa` flag.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDeployArgs } from "../../src/cli/commands";
import { fetchOptions, payloadKey, pick, withBase } from "../../src/client/fetch-shared";
import { fillParams, matchShell, spaRoutes } from "../../src/client/navigate/spa";
import { fetchOrigins } from "../../src/fetch-config";
import { shellPath, spaRoutes as pageSpaRoutes, spaRoutesTag, writeSpaFallback } from "../../src/prerender/spa";
import { fetchData, isClientOnly, payloadTag, withFetchScope, type FetchScope } from "../../src/server/fetch";
import { securityHeaders, withConnectSources } from "../../src/server/headers";

const temp = mkdtempSync(join(tmpdir(), "whippet-spa-units-"));
afterAll(() => {
  rmSync(temp, { recursive: true, force: true });
});

describe("shared rules", () => {
  test("payload keys, apiBase and pick", () => {
    expect(payloadKey("app/pages/index", "posts", "/api/posts")).toBe("app/pages/index#posts#/api/posts");
    expect(payloadKey("a", "b", "/c", "mine")).toBe("mine");
    expect(withBase("/posts", "https://api.example.com/v1/")).toBe("https://api.example.com/v1/posts");
    expect(withBase("posts", "/api")).toBe("/api/posts");
    expect(withBase("https://other.test/x", "/api")).toBe("https://other.test/x");
    expect(withBase("//cdn.test/x", "/api")).toBe("//cdn.test/x");
    expect(withBase("/posts", "")).toBe("/posts");
    expect(withBase("/posts", 3)).toBe("/posts");
    expect(pick([{ id: 1, secret: "x" }, 2], ["id"])).toEqual([{ id: 1 }, 2]);
    expect(pick({ id: 1, secret: "x", name: "a" }, ["id", "name", "missing"])).toEqual({ id: 1, name: "a" });
    expect(pick("text", ["id"])).toBe("text");
    expect(pick({ a: 1 }, undefined)).toEqual({ a: 1 });
    expect(fetchOptions(null)).toEqual({});
    expect(fetchOptions([1])).toEqual({});
    expect(fetchOptions({ lazy: true })).toEqual({ lazy: true });
  });
});

describe("the fetch config and connect-src", () => {
  test("origins are checked and apiBase's origin is added", () => {
    expect(fetchOrigins(undefined, undefined)).toEqual([]);
    expect(fetchOrigins({ origins: ["https://a.test/", "https://a.test"] }, "http://localhost:4319/v1")).toEqual([
      "https://a.test",
      "http://localhost:4319",
    ]);
    expect(fetchOrigins({}, "/api")).toEqual([]);
    expect(() => fetchOrigins({ origins: ["https://a.test/path"] }, undefined)).toThrow(
      'whippet: fetch.origins: "https://a.test/path" is not an origin.',
    );
    expect(() => fetchOrigins({ origins: ["ftp://a.test"] }, undefined)).toThrow("is not an origin");
    expect(() => fetchOrigins({ origins: ["nope"] }, undefined)).toThrow("is not an origin");
    // Plain JavaScript configs can pass anything.
    expect(() => fetchOrigins({ origins: "https://a.test" as never }, undefined)).toThrow("must be a list of origins");
  });

  test("connect-src starts from default-src, keeps its own list, and is left alone without a restriction", () => {
    const origins = ["https://api.test"];
    expect(
      withConnectSources({ directives: { "default-src": ["'self'"] } }, origins).directives["connect-src"],
    ).toEqual(["'self'", "https://api.test"]);
    expect(
      withConnectSources({ directives: { "connect-src": ["'none'"] } }, origins).directives["connect-src"],
    ).toEqual(["https://api.test"]);
    const open = { directives: { "script-src": ["'self'"] } };
    expect(withConnectSources(open, origins)).toBe(open);
    const any = { directives: { "connect-src": ["*"] } };
    expect(withConnectSources(any, origins)).toBe(any);
    expect(withConnectSources(any, [])).toBe(any);
    expect(
      securityHeaders({ contentSecurityPolicy: { directives: { "default-src": ["'self'"] } } }, origins)[
        "content-security-policy"
      ],
    ).toBe("default-src 'self'; connect-src 'self' https://api.test; frame-ancestors 'self'");
  });
});

describe("the server fetch", () => {
  const scope = (overrides: Partial<FetchScope> = {}): FetchScope => ({
    request: new Request("http://site.test/page"),
    dispatch: (request) => Promise.resolve(Response.json({ path: new URL(request.url).pathname })),
    origins: [],
    apiBase: undefined,
    clientOnly: false,
    ...overrides,
  });

  test("outside a page request nothing is fetched and the template sees pending", async () => {
    const result = await fetchData<string[]>({ id: "c", name: "a", url: () => "/x", options: () => ({ default: [] }) });
    expect([result.data, result.pending, result.error]).toEqual([[], true, null]);
    await result.refresh();
    expect(payloadTag()).toBe("");
    expect(isClientOnly()).toBe(false);
  });

  test("a key fetched twice in one page is fetched once", async () => {
    let calls = 0;
    const html = await withFetchScope(
      scope({
        dispatch: () => {
          calls += 1;
          return Promise.resolve(Response.json([1]));
        },
      }),
      async () => {
        await fetchData({ id: "c", name: "a", url: () => "/x" });
        const again = await fetchData({ id: "c", name: "a", url: () => "/x" });
        expect(again.data).toEqual([1]);
        return payloadTag();
      },
    );
    expect(calls).toBe(1);
    expect(html).toBe(
      '<script type="application/json" id="whippet-data">{"origins":[],"data":{"c#a#/x":{"data":[1]}}}</script>',
    );
  });

  test("apiBase on the same origin is dispatched in process; listed origins use fetch", async () => {
    const api = Bun.serve({ port: 0, fetch: (request) => Response.json({ from: new URL(request.url).pathname }) });
    try {
      const other = `http://127.0.0.1:${String(api.port)}`;
      const result = await withFetchScope(scope({ apiBase: "/api", origins: [other] }), async () => ({
        own: (await fetchData({ id: "c", name: "a", url: () => "/posts" })).data,
        listed: (await fetchData({ id: "c", name: "b", url: () => `${other}/x` })).data,
        clientOnly: isClientOnly(),
      }));
      expect(result).toEqual({ own: { path: "/api/posts" }, listed: { from: "/x" }, clientOnly: false });
    } finally {
      await api.stop(true);
    }
  });

  test("an absolute apiBase is allowed without listing it", async () => {
    const api = Bun.serve({ port: 0, fetch: () => Response.json("ok") });
    try {
      const base = `http://127.0.0.1:${String(api.port)}/v1`;
      const data = await withFetchScope(scope({ apiBase: base }), async () => {
        return (await fetchData({ id: "c", name: "a", url: () => "/x" })).data;
      });
      expect(data).toBe("ok");
    } finally {
      await api.stop(true);
    }
  });

  test("bad URLs, JSON that is not JSON and network errors become the error state", async () => {
    const results = await withFetchScope(
      scope({
        dispatch: (request) =>
          new URL(request.url).pathname === "/text"
            ? Promise.resolve(new Response("plain"))
            : Promise.reject(new Error("down")),
      }),
      async () => [
        (await fetchData({ id: "c", name: "a", url: () => "http://[bad" })).error,
        (await fetchData({ id: "c", name: "b", url: () => "/text" })).error?.status,
        (await fetchData({ id: "c", name: "c", url: () => "/down" })).error,
      ],
    );
    expect(results[0]).toEqual({ status: 0, message: "Not a URL: http://[bad" });
    expect(results[1]).toBe(0);
    expect(results[2]).toEqual({ status: 0, message: "down" });
  });

  test("a client-only page fetches nothing", async () => {
    const result = await withFetchScope(scope({ clientOnly: true }), async () => ({
      clientOnly: isClientOnly(),
      pending: (await fetchData({ id: "c", name: "a", url: () => "/x" })).pending,
      tag: payloadTag(),
    }));
    expect(result).toEqual({ clientOnly: true, pending: true, tag: "" });
  });
});

describe("SPA builds", () => {
  test("shell paths and the table tag", () => {
    expect(shellPath("/posts/:id")).toBe("/posts/[id]");
    expect(shellPath("/docs/*")).toBe("/docs/[...]");
    expect(spaRoutesTag([{ pattern: "/a/:b", shell: "/a/[b]<" }])).toBe(
      '<script type="application/json" id="whippet-spa">[{"pattern":"/a/:b","shell":"/a/[b]\\u003c"}]</script>',
    );
  });

  test("the fallback comes from 404.html, else index.html, else nothing", async () => {
    const routes = [{ pattern: "/p/:id", shell: "/p/[id]" }];
    const empty = join(temp, "empty");
    expect(await writeSpaFallback(empty, routes)).toBe(false);
    const withIndex = join(temp, "index");
    mkdirSync(withIndex, { recursive: true });
    writeFileSync(join(withIndex, "index.html"), "<html><body><p>home</p></body></html>");
    expect(await writeSpaFallback(withIndex, routes)).toBe(true);
    expect(readFileSync(join(withIndex, "200.html"), "utf8")).toBe(
      `<html><body><p>home</p>${spaRoutesTag(routes)}</body></html>`,
    );
    writeFileSync(join(withIndex, "404.html"), "<p>none</p>");
    expect(await writeSpaFallback(withIndex, routes)).toBe(true);
    expect(readFileSync(join(withIndex, "404.html"), "utf8")).toBe(`<p>none</p>${spaRoutesTag(routes)}`);
  });

  test("a URL finds its shell and parameters", () => {
    const routes = [
      { pattern: "/posts/:id", shell: "/posts/[id]" },
      { pattern: "/docs/*", shell: "/docs/[...]" },
    ];
    expect(matchShell(routes, "/posts/42")).toEqual({ shell: "/posts/[id]", params: { id: "42" } });
    expect(matchShell(routes, "/posts/a%20b/")).toEqual({ shell: "/posts/[id]", params: { id: "a b" } });
    expect(matchShell(routes, "/docs/a/b")).toEqual({ shell: "/docs/[...]", params: { "*": "a/b" } });
    expect(matchShell(routes, "/posts")).toBeNull();
    expect(matchShell(routes, "/posts/1/2")).toBeNull();
    expect(matchShell(routes, "/other")).toBeNull();
  });

  test("--spa needs --static", () => {
    expect(parseDeployArgs(["--static", "--spa"])).toEqual({ mode: "static", prerender: false, rest: [], spa: true });
    expect(parseDeployArgs(["--spa"])).toBe(
      "--spa needs --static: an SPA build is a static site whose pages are shells.",
    );
  });
});

describe("shells in the browser, without a DOM", () => {
  /** A stand-in for the few Document methods the module uses; Bun has no DOM. */
  function fakeDocument(table: string | null, caps: (string | null)[]) {
    const elements = caps.map((value) => {
      let current = value;
      return {
        getAttribute: () => current,
        setAttribute: (_name: string, next: string) => {
          current = next;
        },
        value: () => current,
      };
    });
    const page = {
      getElementById: () => (table === null ? null : { textContent: table }),
      querySelectorAll: () => elements,
    };
    // The module reads only these members; a structural stand-in is enough for its logic.
    return { page: page as unknown as Document, elements };
  }

  test("the table is read defensively", () => {
    expect(spaRoutes(fakeDocument(null, []).page)).toEqual([]);
    expect(spaRoutes(fakeDocument("{", []).page)).toEqual([]);
    expect(spaRoutes(fakeDocument('{"a":1}', []).page)).toEqual([]);
    expect(spaRoutes(fakeDocument('[{"pattern":"/a/:b","shell":"/a/[b]"},{"pattern":1},null]', []).page)).toEqual([
      { pattern: "/a/:b", shell: "/a/[b]" },
    ]);
  });

  test("captured placeholders get the URL's parameters, nothing else changes", () => {
    const { page, elements } = fakeDocument(null, [
      '{"params.id":"[id]","params.other":"keep","title":"[id]"}',
      '{"params.*":"[...]"}',
      "not json",
      "3",
      '{"params.id":"[id]"}',
    ]);
    fillParams(page, { id: "42", "*": "a/b" });
    expect(elements.map((element) => element.value())).toEqual([
      '{"params.id":"42","params.other":"keep","title":"[id]"}',
      '{"params.*":"a/b"}',
      "not json",
      "3",
      '{"params.id":"42"}',
    ]);
    fillParams(page, {});
  });

  test("the build finds the pages with parameters", () => {
    const root = join(temp, "project");
    mkdirSync(join(root, "app/pages/posts"), { recursive: true });
    writeFileSync(join(root, "app/pages/index.whip"), "p home\n");
    writeFileSync(join(root, "app/pages/posts/[id].whip"), "p post\n");
    expect(pageSpaRoutes({}, root)).toEqual([{ pattern: "/posts/:id", shell: "/posts/[id]" }]);
  });
});
