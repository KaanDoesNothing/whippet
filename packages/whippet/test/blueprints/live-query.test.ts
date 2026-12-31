/**
 * Live queries (decision 0606): `listen db.<table>` subscribes a component to `model:<name>`, a committed write
 * streams a refresh with ids only, the refresh re-runs the guard and the query, and a model that never publishes
 * is a developer error.
 */
import { beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { Elysia } from "elysia";
import { whippet } from "../../src/elysia";
import { listenTarget } from "../../src/realtime/model-topic";
import { topicList } from "../../src/realtime/token";
import { typeProblems, TYPE_CHECK_TIMEOUT } from "../check/helpers";
import { payloadOf, readUntil } from "../realtime/fixtures";
import LiveArticles from "./fixtures/LiveArticles.whip";
import LiveSecrets from "./fixtures/LiveSecrets.whip";
import { access, articles, db } from "./fixtures/live-db";

setDefaultTimeout(TYPE_CHECK_TIMEOUT);

const SECRET = "live-query-tests-secret-of-32-bytes-or-more";

function app() {
  return new Elysia()
    .use(whippet({ secret: SECRET, production: false }))
    .get("/", ({ render }) => render(LiveArticles, {}))
    .get("/secrets", ({ render }) => render(LiveSecrets, {}));
}

/** Posts JSON same-origin, as the browser does. */
function postJson(
  server: { handle(request: Request): Promise<Response> },
  path: string,
  body: unknown,
  signal?: AbortSignal,
) {
  return server.handle(
    new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
      body: JSON.stringify(body),
      ...(signal === undefined ? {} : { signal }),
    }),
  );
}

async function rendered(server: ReturnType<typeof app>) {
  const html = await (await server.handle(new Request("http://localhost/"))).text();
  return {
    html,
    snapshot: /data-whippet="([^"]+)"/.exec(html)?.[1] ?? "",
    listen: /data-w-listen="([^"]+)"/.exec(html)?.[1] ?? "",
  };
}

beforeEach(async () => {
  access.allowed = true;
  await db.sql`DELETE FROM articles`;
});

describe("listen with a model", () => {
  test("a model and a table stand for model:<name>; strings stay topics", () => {
    expect(listenTarget("X", articles)).toBe("model:articles");
    expect(listenTarget("X", db.articles)).toBe("model:articles");
    expect(listenTarget("X", "orders")).toBe("orders");
    expect(listenTarget("X", null)).toBeNull();
    expect(topicList("X", [db.articles, articles, "orders"])).toEqual(["model:articles", "orders"]);
    expect(() => topicList("X", { model: { name: 1 } })).toThrow("is not a topic");
  });

  test("a model with publish: false is a developer error naming the fix", async () => {
    expect(() => listenTarget("Secrets", db.secrets)).toThrow("`publish: false`");
    const response = await app().handle(new Request("http://localhost/secrets"));
    expect(response.status).toBe(500);
  });

  test("the token lists model:articles", async () => {
    const { listen } = await rendered(app());
    expect(payloadOf(listen).k).toEqual(["model:articles"]);
  });
});

describe("a live query", () => {
  test("a write streams a refresh with ids only, and the refresh renders the new rows", async () => {
    const server = app();
    const { listen, snapshot } = await rendered(server);
    const controller = new AbortController();
    const stream = await postJson(server, "/_whippet/events", { tokens: [listen] }, controller.signal);
    expect(stream.status).toBe(200);
    const reading = readUntil(stream, (text) => text.includes("event: refresh"));
    await Bun.sleep(20);
    await db.articles.insert({ title: "Secret title", published: true });
    const text = await reading;
    controller.abort();
    const data = /event: refresh\ndata: (.+)\n/.exec(text)?.[1] ?? "{}";
    expect(JSON.parse(data)).toEqual({
      r: [0],
      e: [{ topic: "model:articles", detail: { event: "created", ids: [expect.any(Number) as number] }, r: [0] }],
    });
    // The push channel never carries row data.
    expect(text).not.toContain("Secret title");
    const refreshed = await postJson(server, "/_whippet", { snapshot, bindings: {}, refresh: true });
    expect(refreshed.status).toBe(200);
    // The refresh answer is JSON with the new HTML.
    const body = (await refreshed.json()) as { html: string };
    expect(body.html).toContain(">Secret title</li>");
  });

  test("rows the query does not match are not shown after a refresh", async () => {
    const server = app();
    const { snapshot } = await rendered(server);
    await db.articles.insert({ title: "Draft", published: false });
    const body = (await (await postJson(server, "/_whippet", { snapshot, bindings: {}, refresh: true })).json()) as {
      html: string;
    };
    expect(body.html).not.toContain("Draft");
  });

  test("every refresh runs the guard again: access taken away answers 403", async () => {
    const server = app();
    const { snapshot } = await rendered(server);
    access.allowed = false;
    await db.articles.insert({ title: "After", published: true });
    const refreshed = await postJson(server, "/_whippet", { snapshot, bindings: {}, refresh: true });
    expect(refreshed.status).toBe(403);
    expect(await refreshed.text()).not.toContain("After");
  });

  test("several components on several pages hear the same write", async () => {
    const server = app();
    const one = await rendered(server);
    const two = await rendered(server);
    const controller = new AbortController();
    const stream = await postJson(server, "/_whippet/events", { tokens: [one.listen, two.listen] }, controller.signal);
    const reading = readUntil(stream, (text) => text.includes("event: refresh"));
    await Bun.sleep(20);
    await db.articles.insertMany([
      { title: "A", published: true },
      { title: "B", published: true },
    ]);
    const text = await reading;
    controller.abort();
    const data = JSON.parse(/event: refresh\ndata: (.+)\n/.exec(text)?.[1] ?? "{}") as { r: number[] };
    expect(data.r).toEqual([0, 1]);
  });
});

describe("whippet check", () => {
  test("types listen as a topic, a model, a table, or a list of them", () => {
    const db = [
      "export const posts = { name: 'posts', publish: true, primaryKey: 'id' };",
      "export const db = { posts: { model: posts } };",
    ].join("\n");
    const component = (line: string) => `@import { db, posts } from "./db"\n\n@server\n  ${line}\n\np Posts\n`;
    expect(typeProblems(component("listen db.posts"), { "db.ts": db })).toEqual([]);
    expect(typeProblems(component('listen [posts, db.posts, "news"]'), { "db.ts": db })).toEqual([]);
    expect(typeProblems(component("listen { name: 1 }"), { "db.ts": db }).join("\n")).toContain("TS2");
  }, 30_000);
});
