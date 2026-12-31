/**
 * `fetch` lines on the server (decisions 0503 to 0507): the page renders with the data, the payload carries only
 * what `pick` keeps, same-origin calls are answered in process, cookies follow only `credentials: "include"`, and
 * `lazy`, `server: false`, `immediate: false` and `render: "client"` pages render without fetching.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { whippet, type WhippetOptions } from "../../src/elysia";
import type { Context } from "../../src/index";

const SECRET = "x".repeat(32);
// Inside the project, where the .whip loader compiles files.
const root = mkdtempSync(join(import.meta.dir, ".project-"));
// Component ids are paths from the project root.
const id = relative(join(import.meta.dir, "../../../.."), root).replaceAll("\\", "/");
const emptyContext = (): Context => Object.create(null) as Context;

function file(path: string, text: string): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
}

file(
  "app/pages/_layout.whip",
  `html
  head
    @whippetHead
  body
    @children
`,
);
file(
  "app/pages/index.whip",
  `@client
  state page = 1
  fetch posts: { id: number; title: string }[] = \`/api/posts?page=\${page}\`, { pick: ["id", "title"] }

@if posts.pending
  p Loading
@else if posts.error
  p.error {posts.error.message}
@else
  ul
    @for post in posts.data key post.id
      li {post.title}
`,
);
file(
  "app/pages/lazy.whip",
  `@client
  fetch posts = "/api/posts", { lazy: true }

@if posts.pending
  p Loading
@else
  p Loaded
`,
);
file(
  "app/pages/idle.whip",
  `@client
  fetch posts = "/api/posts", { immediate: false, default: [] }

@if posts.pending
  p Loading
@else
  p {posts.data.length} posts
`,
);
file(
  "app/pages/browser.whip",
  `@client
  fetch posts = "/api/posts", { server: false }

@if posts.pending
  p Loading
@else
  p Loaded
`,
);
file(
  "app/pages/missing.whip",
  `@client
  fetch thing = "/api/missing"

@if thing.error
  p.error {thing.error.status}
@else
  p Found
`,
);
file(
  "app/pages/me.whip",
  `@client
  fetch me = "/api/me", { credentials: "include", key: "me" }
  fetch anon = "/api/me", { key: "anon" }

p#me {me.data}
p#anon {anon.data}
`,
);
file(
  "app/pages/other.whip",
  `@client
  fetch remote = "https://elsewhere.test/x"

@if remote.error
  p.error {remote.error.message}
`,
);
// The page's own origin, written out, as a line written against the dev server would (decision 0817).
file(
  "app/pages/absolute.whip",
  `@client
  fetch posts: { id: number }[] = "http://localhost/api/posts", { pick: ["id"] }

@if posts.error
  p.error {posts.error.message}
@else
  p.ok {posts.data?.length ?? 0} posts
`,
);
file(
  "app/pages/shell/index.whip",
  `@client
  fetch posts = "/api/posts"

@if posts.pending
  p Loading
@else
  p Loaded
`,
);
// Late content of a streamed page (decision 0776): a component with a fetch line, in the shell and in a block.
file(
  "app/components/Posts.whip",
  `@props
  page: number

@client
  fetch posts: { id: number }[] = \`/api/posts?page=\${String(page)}\`, { pick: ["id"] }

@if !posts.pending
  p.posts {posts.data?.length ?? 0} posts
`,
);
file(
  "app/pages/late.whip",
  `@import Posts from "../components/Posts.whip"

@route
  load ready = defer(new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 30)))

Posts(page={1})
@await ready
  Posts(page={1})
  Posts(page={2})
@pending
  p Waiting
`,
);
let calls = 0;
file(
  "app/api/posts.ts",
  `export const GET = ({ query }: { query: Record<string, string | undefined> }) => {
  (globalThis as { fetchCalls?: number }).fetchCalls = ((globalThis as { fetchCalls?: number }).fetchCalls ?? 0) + 1;
  const page = Number(query.page ?? "1");
  return [{ id: page * 10 + 1, title: "Post <" + String(page) + ">", secret: "hunter2" }];
};
`,
);
file(
  "app/api/me.ts",
  `export const GET = ({ request }: { request: Request }) => request.headers.get("cookie") ?? "none";\n`,
);

function app(overrides: Partial<WhippetOptions> = {}) {
  return new Elysia().use(
    whippet({
      secret: SECRET,
      context: emptyContext,
      identity: () => "guest",
      production: false,
      root,
      pages: "app/pages",
      api: "app/api",
      ...overrides,
    }),
  );
}

const plain = app({ routeRules: { "/shell/**": { ssr: false } } });

function counted(): number {
  const value = (globalThis as { fetchCalls?: number }).fetchCalls ?? 0;
  return value - calls;
}

async function get(path: string, target = plain, headers: Record<string, string> = {}): Promise<string> {
  calls = (globalThis as { fetchCalls?: number }).fetchCalls ?? 0;
  const response = await target.handle(new Request(`http://localhost${path}`, { headers }));
  return response.text();
}

function payload(html: string): unknown {
  const match = /<script type="application\/json" id="whippet-data">(.*?)<\/script>/.exec(html);
  return match?.[1] === undefined ? null : JSON.parse(match[1]);
}

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("fetch lines on the server", () => {
  test("the page renders with the data, fetched once in process", async () => {
    const html = await get("/");
    expect(html).toContain('<li data-w-key="11">Post &lt;1&gt;</li>');
    expect(html).not.toContain("Loading");
    expect(counted()).toBe(1);
  });

  test("the payload holds only the picked fields, escaped, at the end of the body", async () => {
    const html = await get("/");
    expect(html).not.toContain("hunter2");
    expect(html).not.toContain("Post <1>");
    expect(html.indexOf('id="whippet-data"')).toBeLessThan(html.indexOf("</body>"));
    expect(payload(html)).toEqual({
      origins: [],
      data: { [`${id}/app/pages/index#posts#/api/posts?page=1`]: { data: [{ id: 11, title: "Post <1>" }] } },
    });
  });

  test("lazy and server: false render pending without fetching", async () => {
    expect(await get("/lazy")).toContain("<p>Loading</p>");
    expect(counted()).toBe(0);
    expect(await get("/browser")).toContain("<p>Loading</p>");
    expect(counted()).toBe(0);
  });

  test("immediate: false renders the default, not pending", async () => {
    const html = await get("/idle");
    expect(html).toContain("<p>0 posts</p>");
    expect(counted()).toBe(0);
    expect(payload(html)).toBeNull();
  });

  test("an error answer renders the error state and goes into the payload", async () => {
    const html = await get("/missing");
    expect(html).toContain('<p class="error">404</p>');
    expect(payload(html)).toEqual({
      origins: [],
      data: {
        [`${id}/app/pages/missing#thing#/api/missing`]: { error: { status: 404, message: "Request failed: 404" } },
      },
    });
  });

  test("cookies reach a same-origin call only with credentials: include", async () => {
    const html = await get("/me", plain, { cookie: "token=abc" });
    expect(html).toContain('<p id="me" data-w-text="4">token=abc</p>');
    expect(html).toContain('<p id="anon" data-w-text="5">none</p>');
  });

  test("an origin the config does not list is refused without a request", async () => {
    const html = await get("/other");
    expect(html).toContain("https://elsewhere.test is not in the fetch origins of the config.");
  });

  test("render: client (ssr: false) renders the shell with pending and no payload", async () => {
    const html = await get("/shell");
    expect(html).toContain("<p>Loading</p>");
    expect(counted()).toBe(0);
    expect(payload(html)).toBeNull();
  });

  test("listed origins reach the payload tag, and the policy's connect-src", async () => {
    const listed = app({
      fetch: { origins: ["https://api.example.com"] },
      securityHeaders: { contentSecurityPolicy: { directives: { "default-src": ["'self'"] } } },
    });
    const response = await listed.handle(new Request("http://localhost/idle"));
    expect(response.headers.get("content-security-policy")).toContain("connect-src 'self' https://api.example.com");
    expect(payload(await response.text())).toEqual({ origins: ["https://api.example.com"], data: {} });
  });

  test("late content of a streamed page carries the payload entries the shell did not have", async () => {
    const html = await get("/late");
    const shell = html.slice(0, html.indexOf("<!--w:s-->"));
    const key = (page: number) => `${id}/app/components/Posts#posts#/api/posts?page=${String(page)}`;
    expect(payload(shell)).toEqual({ origins: [], data: { [key(1)]: { data: [{ id: 11 }] } } });
    const chunk = /<template data-w-chunk="1" data-w-data="([^"]*)">/.exec(html)?.[1] ?? "";
    // Only the entry for page 2: page 1 was in the shell's payload already, and was not fetched twice.
    expect(JSON.parse(chunk.replaceAll("&quot;", '"'))).toEqual({ [key(2)]: { data: [{ id: 21 }] } });
    expect(counted()).toBe(2);
    expect(html).not.toContain("hunter2");
  });
});

describe("the page's own origin is site.url's (0817)", () => {
  const site = { url: "https://example.com", sitemap: false } as const;

  test("in production, the Host header no longer names the own origin", async () => {
    const production = app({ site, production: true });
    // Relative lines still go to the app, in process, whatever the Host header says.
    expect(await get("/", production)).toContain('<li data-w-key="11">Post &lt;1&gt;</li>');
    expect(counted()).toBe(1);
    // A line naming the request's host is another origin now, refused without a request.
    const html = await get("/absolute", production);
    expect(html).toContain("http://localhost is not in the fetch origins of the config.");
    expect(counted()).toBe(0);
  });

  test("outside production the dev server's own address keeps working", async () => {
    expect(await get("/absolute", app({ site }))).toContain('<p class="ok">1 posts</p>');
    expect(counted()).toBe(1);
  });

  test("without site.url the request's origin is the own origin, as before", async () => {
    expect(await get("/absolute", app({ production: true }))).toContain('<p class="ok">1 posts</p>');
  });
});
