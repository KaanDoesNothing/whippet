/**
 * Cache tags and purging (decisions 0743 and 0744): responses carry their rule's tags and the models they read,
 * purging a tag removes tagged pages from the page cache and calls the CDN purger, and model writes purge their
 * model's tag.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { join } from "node:path";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";
import { cdnConfig, configureCdn, purgeTags, tagsOf, withCacheTags } from "../../src/server/cache-tags";
import { invalidate } from "../../src/storage/index";
import { db } from "./fixtures/app/db";

const SECRET = "x".repeat(32);
const ROOT = join(import.meta.dir, "fixtures");
// These tests read no Context field; the assertion keeps them type-checking whatever fields an application adds.
const emptyContext = (): Context => Object.create(null) as Context;
const records: { readonly message: string }[] = [];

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

const purged: string[][] = [];
const server = app({
  routeRules: { "/posts": { swr: 600, tags: ["blog"] }, "/**": { tags: ["site"] } },
  cdn: {
    purge: async (tags) => {
      purged.push([...tags]);
      await Promise.resolve();
    },
  },
});

afterAll(async () => {
  await invalidate("pages");
  configureCdn(null);
});

const get = (path: string) => server.handle(new Request(`http://localhost${path}`));

describe("cache tags", () => {
  test("a page carries its rules' tags and the models it read", async () => {
    const response = await get("/posts");
    expect(response.headers.get("surrogate-key")).toBe("site blog posts");
    expect(response.headers.get("cache-tag")).toBe("site,blog,posts");
    expect(response.headers.get("cdn-tag")).toBeNull();
  });

  test("a page with tags is rendered whole, not streamed", async () => {
    const text = await (await get("/")).text();
    expect(text).toContain("<li>First</li>");
    expect(text).not.toContain("data-w-chunk");
  });

  test("a model write purges the cached pages that read it, and the CDN", async () => {
    await invalidate("pages");
    const first = await (await get("/posts")).text();
    expect(await (await get("/posts")).text()).toBe(first);
    purged.length = 0;
    const author = await db.users.insert({ email: "ada@example.com", name: "Ada", teamId: null });
    await db.posts.insert({ userId: author.id, title: "Fresh" });
    expect(purged).toContainEqual(["posts"]);
    const after = await (await get("/posts")).text();
    expect(after).not.toBe(first);
  });

  test("invalidate(tag) purges tagged pages and calls the purger", async () => {
    const before = await (await get("/posts")).text();
    expect(await (await get("/posts")).text()).toBe(before);
    purged.length = 0;
    await invalidate("blog");
    expect(purged).toEqual([["blog"]]);
    expect(await (await get("/posts")).text()).not.toBe(before);
  });

  test("a purger that fails is logged and the purge still succeeds", async () => {
    configureCdn(
      cdnConfig({
        purge: () => Promise.reject(new Error("CDN down")),
        headers: ["cdn-tag"],
      }),
    );
    await purgeTags(["posts", "posts", ""]);
    expect(records.some((record) => record.message === "CDN purge failed")).toBe(true);
    const response = await withCacheTags(["a b", "c"], () => Promise.resolve(new Response("x")));
    expect(response.headers.get("cdn-tag")).toBe("a-b,c");
    expect(tagsOf(response)).toEqual(["a-b", "c"]);
    expect(tagsOf(new Response("y"))).toEqual([]);
    await purgeTags([]);
    configureCdn(cdnConfig(true));
  });
});

describe("the cdn option", () => {
  test("true, false and objects", () => {
    expect(cdnConfig(undefined)).toBeNull();
    expect(cdnConfig(false)).toBeNull();
    expect(cdnConfig(true)).toEqual({ purge: null, headers: ["surrogate-key", "cache-tag"] });
    expect(cdnConfig({ headers: ["cdn-tag"] })?.headers).toEqual(["cdn-tag"]);
  });

  test("bad values stop startup with a fix", () => {
    expect(() => cdnConfig("yes")).toThrow("whippet: cdn: must be true or an object.");
    expect(() => cdnConfig({ purge: "x" })).toThrow("whippet: cdn.purge: must be a function.");
    expect(() => cdnConfig({ headers: ["x-tags"] })).toThrow("whippet: cdn.headers:");
  });

  test("long tag lists are cut at 1024 bytes", async () => {
    configureCdn(cdnConfig(true));
    const tags = Array.from({ length: 200 }, (_, i) => `tag-number-${String(i)}`);
    const response = await withCacheTags(tags, () => Promise.resolve(new Response("x")));
    expect(response.headers.get("surrogate-key")?.length ?? 0).toBeLessThanOrEqual(1024);
    expect(response.headers.get("surrogate-key")?.startsWith("tag-number-0 tag-number-1")).toBe(true);
  });
});
