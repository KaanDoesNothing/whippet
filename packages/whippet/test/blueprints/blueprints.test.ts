/**
 * Blueprint REST endpoints (decisions 0600 to 0605): listing, paging, filters, sorts, fields, writes, policies,
 * sessions and API tokens, overrides, and the attacks they must refuse.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Elysia, t } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { currentUser, definePolicy, memoryAccountStore, type AccountUser } from "../../src/accounts/index";
import { defineBlueprints, defineModel, sql, type BlueprintOptions } from "../../src/data/index";
import { whippet, type WhippetOptions } from "../../src/elysia";
import { testData } from "../../src/test/data";
import type { Column } from "../../src/data/columns";
import { coerce } from "../../src/blueprints/params";
import { browser } from "../accounts/helpers";

const SECRET = "blueprint-tests-secret-of-32-bytes-or-more";

const posts = defineModel("posts", {
  columns: {
    id: t.Integer(),
    title: t.String({ minLength: 1, maxLength: 80 }),
    body: t.Optional(t.String({ default: "" })),
    status: t.Optional(t.UnionEnum(["draft", "published"])),
    authorId: t.String(),
    internalNote: t.Optional(t.String({ default: "" })),
  },
  timestamps: true,
});
const notes = defineModel("notes", { columns: { id: t.Integer(), text: t.String() } });
const tags = defineModel("tags", {
  columns: { id: t.Integer(), name: t.String() },
  indexes: [{ columns: ["name"], unique: true }],
});
definePolicy("tags", { create: () => true });
// Cards may be written on the open board only: the rules need the values, not just the user (decision 0882).
const cards = defineModel("cards", { columns: { id: t.Integer(), board: t.String(), title: t.String() } });
const onOpenBoard = (_: AccountUser, card: { board?: unknown }) => card.board === "open";
definePolicy("cards", { show: () => true, create: onOpenBoard, update: onOpenBoard });

definePolicy("posts", {
  list: () => true,
  show: (user: AccountUser, post: { status: string; authorId: string }) =>
    post.status === "published" || post.authorId === user.id,
  create: () => true,
  update: (user: AccountUser, post: { authorId: string }) => post.authorId === user.id,
  delete: (user: AccountUser, post: { authorId: string }) => post.authorId === user.id,
});

const POSTS: BlueprintOptions<typeof posts> = {
  actions: ["list", "show", "create", "update", "delete"],
  filters: ["status", "authorId"],
  sort: ["createdAt", "title"],
  fields: ["title", "body", "status", "authorId", "createdAt"],
  writable: ["title", "body", "status"],
  perPage: 2,
  maxPerPage: 5,
  assign: (ctx) => ({ authorId: currentUser(ctx)?.id ?? "" }),
};

function makeApp(extra: Partial<WhippetOptions> = {}, postsOptions: BlueprintOptions<typeof posts> = POSTS) {
  const db = testData({ posts, notes, tags, cards });
  const store = memoryAccountStore();
  const app = new Elysia().use(
    whippet({
      secret: SECRET,
      session: {},
      email: { from: "hello@example.com", transport: "test" },
      accounts: { store, apiTokens: { scopes: ["posts.list", "posts.show", "posts.create"] } },
      http: { maxBody: 2048 },
      blueprints: defineBlueprints({
        data: db,
        // `notes` has no policy: every request is refused.
        models: {
          posts: postsOptions,
          notes: { actions: ["list", "create"], fields: ["text"], writable: ["text"] },
          tags: { actions: ["create"], fields: ["name"], writable: ["name"] },
          cards: { actions: ["show", "create", "update"], fields: ["board", "title"], writable: ["board", "title"] },
        },
      }),
      ...extra,
    }),
  );
  return { app, db, store };
}

type App = ReturnType<typeof makeApp>["app"];
type Visitor = ReturnType<typeof browser>;

async function signUp(app: App, name: string): Promise<Visitor> {
  const visitor = browser(app);
  const response = await visitor.post("/auth/sign-up", {
    name,
    email: `${name.toLowerCase()}@example.com`,
    password: "correct horse battery",
  });
  expect(response.status).toBe(303);
  return visitor;
}

/** A JSON request with the visitor's cookies, same-origin as a browser's fetch. */
async function call(
  app: App,
  visitor: Visitor | null,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  const cookie = visitor === null ? "" : [...visitor.jar].map(([name, value]) => `${name}=${value}`).join("; ");
  return app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        cookie,
        origin: "http://localhost",
        "sec-fetch-site": "same-origin",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    }),
  );
}

// Typed reads of JSON answers in the tests.
const read = async (response: Response) =>
  (await response.json()) as Record<string, unknown> & { rows: Record<string, unknown>[] };

let shared: ReturnType<typeof makeApp>;
let ada: Visitor;
let bob: Visitor;
let adaId = "";
let adaDraft = 0;
let adaPublished = 0;

beforeAll(async () => {
  shared = makeApp();
  ada = await signUp(shared.app, "Ada");
  bob = await signUp(shared.app, "Bob");
  adaId = (await shared.store.findUserByEmail("ada@example.com"))?.id ?? "";
  for (const [title, status] of [
    ["Alpha", "published"],
    ["Bravo", "draft"],
    ["Charlie", "published"],
    ["Delta", "published"],
  ] as const) {
    const created = await call(shared.app, ada, "POST", "/api/posts", { title, status });
    expect(created.status).toBe(201);
    const row = await read(created);
    if (title === "Bravo") adaDraft = Number(row.id);
    if (title === "Alpha") adaPublished = Number(row.id);
  }
});

describe("list", () => {
  test("answers Page<T> with the allowed fields, paged by perPage", async () => {
    const response = await call(shared.app, ada, "GET", "/api/posts");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const page = await read(response);
    expect(page).toMatchObject({ total: 4, page: 1, pages: 2 });
    expect(page.rows.map((row) => row.title)).toEqual(["Alpha", "Bravo"]);
    expect(Object.keys(page.rows[0] ?? {}).sort()).toEqual(["authorId", "body", "createdAt", "id", "status", "title"]);
  });

  test("filters, sorts and pages within what the blueprint lists", async () => {
    const page = await read(
      await call(shared.app, ada, "GET", "/api/posts?status=published&sort=-title&page=2&perPage=2&fields=title"),
    );
    expect(page).toMatchObject({ total: 3, page: 2, pages: 2 });
    expect(page.rows).toEqual([{ id: adaPublished, title: "Alpha" }]);
    const byAuthor = await read(await call(shared.app, ada, "GET", `/api/posts?authorId=${adaId}&perPage=5`));
    expect(byAuthor.total).toBe(4);
  });

  test("leaves out rows the policy hides from the user", async () => {
    const page = await read(await call(shared.app, bob, "GET", "/api/posts?perPage=5"));
    expect(page.rows.map((row) => row.title)).toEqual(["Alpha", "Charlie", "Delta"]);
  });

  test.each([
    ["internalNote=x", "not a filter"],
    ["role=admin", "not a filter"],
    ["status[gt]=a", "not a filter"],
    ["status=published&status=draft", "more than once"],
    ["status=bogus", "wrong kind"],
    ["status=published'%20OR%201=1--", "wrong kind"],
    ["sort=internalNote", "cannot be sorted"],
    ["sort=-authorId", "cannot be sorted"],
    ["fields=internalNote", '"fields" may list'],
    ["perPage=6", '"perPage"'],
    ["perPage=1000000", '"perPage"'],
    ["perPage=0", '"perPage"'],
    ["page=-1", '"page"'],
    ["page=abc", '"page"'],
  ])("refuses ?%s with a 400", async (query, message) => {
    const response = await call(shared.app, ada, "GET", `/api/posts?${query}`);
    expect(response.status).toBe(400);
    expect(String((await read(response)).error)).toContain(message);
  });
});

describe("show, update and delete", () => {
  test("show answers the row, and a draft only to its author (IDOR answers 404)", async () => {
    const own = await call(shared.app, ada, "GET", `/api/posts/${String(adaDraft)}?fields=title`);
    expect(await own.json()).toEqual({ id: adaDraft, title: "Bravo" });
    expect((await call(shared.app, bob, "GET", `/api/posts/${String(adaDraft)}`)).status).toBe(404);
    expect((await call(shared.app, bob, "GET", "/api/posts/99999")).status).toBe(404);
    expect((await call(shared.app, bob, "GET", "/api/posts/abc")).status).toBe(404);
    expect((await call(shared.app, ada, "GET", `/api/posts/${String(adaDraft)}?fields=internalNote`)).status).toBe(400);
  });

  test("another user may see a published post but not change or delete it", async () => {
    const path = `/api/posts/${String(adaPublished)}`;
    expect((await call(shared.app, bob, "PATCH", path, { title: "Mine now" })).status).toBe(403);
    expect((await call(shared.app, bob, "DELETE", path)).status).toBe(403);
    expect((await call(shared.app, bob, "PATCH", `/api/posts/${String(adaDraft)}`, { title: "x" })).status).toBe(404);
    expect((await call(shared.app, bob, "DELETE", `/api/posts/${String(adaDraft)}`)).status).toBe(404);
  });

  test("the author updates writable fields only", async () => {
    const path = `/api/posts/${String(adaDraft)}`;
    const updated = await call(shared.app, ada, "PATCH", path, { title: "Bravo 2" });
    expect(updated.status).toBe(200);
    expect((await read(updated)).title).toBe("Bravo 2");
    const sneaky = await call(shared.app, ada, "PATCH", path, { authorId: "someone", id: 1 });
    expect(sneaky.status).toBe(422);
    expect((await read(sneaky)).issues).toEqual([
      { path: "/authorId", message: "Not a writable field." },
      { path: "/id", message: "Not a writable field." },
    ]);
    expect((await call(shared.app, ada, "PATCH", path, {})).status).toBe(422);
    expect((await call(shared.app, ada, "PATCH", path, { status: "secret" })).status).toBe(422);
  });

  test("the author deletes; then it is gone", async () => {
    const created = await read(await call(shared.app, ada, "POST", "/api/posts", { title: "Temp" }));
    const path = `/api/posts/${String(created.id)}`;
    const removed = await call(shared.app, ada, "DELETE", path);
    expect(removed.status).toBe(204);
    expect((await call(shared.app, ada, "GET", path)).status).toBe(404);
  });
});

describe("create", () => {
  test("201 with Location; the server sets the author; read-only and unknown fields are refused", async () => {
    const created = await call(shared.app, bob, "POST", "/api/posts", { title: "Bob's", status: "draft" });
    expect(created.status).toBe(201);
    const row = await read(created);
    expect(created.headers.get("location")).toBe(`/api/posts/${String(row.id)}`);
    expect(row.authorId).not.toBe(adaId);
    expect(row).not.toHaveProperty("internalNote");
    for (const body of [
      { title: "x", authorId: adaId },
      { title: "x", id: 1 },
      { title: "x", createdAt: "2020-01-01" },
      { title: "x", internalNote: "hi" },
      { title: "x", __proto__: { status: "published" }, constructor: "y" },
    ]) {
      const response = await call(shared.app, bob, "POST", "/api/posts", body);
      expect(response.status).toBe(422);
    }
  });

  test("409 when a write breaks a unique index, with nothing about the constraint", async () => {
    expect((await call(shared.app, bob, "POST", "/api/tags", { name: "news" })).status).toBe(201);
    const again = await call(shared.app, bob, "POST", "/api/tags", { name: "news" });
    expect(again.status).toBe(409);
    const answer = await read(again);
    expect(answer.status).toBe(409);
    expect(JSON.stringify(answer)).not.toContain("tags.name");
  });

  test("422 with issues for values the model refuses", async () => {
    const tooLong = await call(shared.app, bob, "POST", "/api/posts", { title: "x".repeat(81) });
    expect(tooLong.status).toBe(422);
    expect((await read(tooLong)).issues).toEqual([{ path: "/title", message: expect.any(String) as string }]);
    expect((await call(shared.app, bob, "POST", "/api/posts", {})).status).toBe(422);
    expect((await call(shared.app, bob, "POST", "/api/posts", [1, 2])).status).toBe(422);
    expect((await call(shared.app, bob, "POST", "/api/posts", "null")).status).toBe(422);
  });

  test("415 without JSON, 413 over http.maxBody, 400 for broken JSON", async () => {
    const form = await call(shared.app, bob, "POST", "/api/posts", "title=x", {
      "content-type": "application/x-www-form-urlencoded",
    });
    expect(form.status).toBe(415);
    expect((await call(shared.app, bob, "POST", "/api/posts", { title: "x".repeat(4000) })).status).toBe(413);
    expect((await call(shared.app, bob, "POST", "/api/posts", "{nope")).status).toBe(400);
  });

  test("a cross-site post is refused before the handler", async () => {
    const response = await call(
      shared.app,
      bob,
      "POST",
      "/api/posts",
      { title: "csrf" },
      {
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      },
    );
    expect(response.status).toBe(403);
  });
});

describe("who may call", () => {
  test("a guest gets 401 with WWW-Authenticate, on every action", async () => {
    for (const [method, path] of [
      ["GET", "/api/posts"],
      ["GET", `/api/posts/${String(adaPublished)}`],
      ["POST", "/api/posts"],
      ["PATCH", `/api/posts/${String(adaPublished)}`],
      ["DELETE", `/api/posts/${String(adaPublished)}`],
    ] as const) {
      const response = await call(
        shared.app,
        null,
        method,
        path,
        method === "POST" || method === "PATCH" ? { title: "x" } : undefined,
      );
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
    }
  });

  test("create and update rules see the values, so a row cannot be written or moved where it may not be", async () => {
    const locked = await call(shared.app, ada, "POST", "/api/cards", { board: "locked", title: "x" });
    expect(locked.status).toBe(403);
    expect(await shared.db.cards.count()).toBe(0);
    const created = await call(shared.app, ada, "POST", "/api/cards", { board: "open", title: "x" });
    expect(created.status).toBe(201);
    const id = String((await read(created)).id);
    const moved = await call(shared.app, ada, "PATCH", `/api/cards/${id}`, { board: "locked" });
    expect(moved.status).toBe(403);
    expect((await shared.db.cards.find(Number(id)))?.board).toBe("open");
    const renamed = await call(shared.app, ada, "PATCH", `/api/cards/${id}`, { title: "y" });
    expect(renamed.status).toBe(200);
    expect((await call(shared.app, null, "POST", "/api/cards", { nope: 1 })).status).toBe(401);
  });

  test("a model without a policy refuses everyone", async () => {
    expect((await call(shared.app, ada, "GET", "/api/notes")).status).toBe(403);
    expect((await call(shared.app, ada, "POST", "/api/notes", { text: "x" })).status).toBe(403);
  });

  test("disabled actions are 405 with Allow; PUT is not update", async () => {
    const put = await call(shared.app, ada, "PUT", `/api/posts/${String(adaPublished)}`, { title: "x" });
    expect(put.status).toBe(405);
    expect(put.headers.get("allow")).toBe("GET, PATCH, DELETE");
    const notes = await call(shared.app, ada, "GET", "/api/notes/1");
    expect(notes.status).toBe(404);
  });

  test("an API token works within its scopes", async () => {
    const created = await ada.post("/auth/settings/tokens", { name: "CI", scopes: ["posts.list"], days: "30" });
    expect(created.status).toBe(303);
    const token = /whp_[\w-]{43}/.exec(await ada.text("/auth/settings"))?.[0] ?? "";
    const bearer = { authorization: `Bearer ${token}` };
    expect((await call(shared.app, null, "GET", "/api/posts", undefined, bearer)).status).toBe(200);
    expect((await call(shared.app, null, "GET", `/api/posts/${String(adaPublished)}`, undefined, bearer)).status).toBe(
      404,
    );
    expect((await call(shared.app, null, "POST", "/api/posts", { title: "x" }, bearer)).status).toBe(403);
  });
});

describe("scope", () => {
  test("a scope limits every lookup, and a filter cannot widen it", async () => {
    const { app } = makeApp({}, { ...POSTS, scope: (ctx) => ({ authorId: currentUser(ctx)?.id ?? "" }) });
    const one = await signUp(app, "One");
    const two = await signUp(app, "Two");
    const post = await read(await call(app, one, "POST", "/api/posts", { title: "Hers", status: "published" }));
    const theirs = await read(await call(app, two, "GET", `/api/posts?authorId=${String(post.authorId)}`));
    expect(theirs.total).toBe(0);
    expect((await call(app, two, "GET", `/api/posts/${String(post.id)}`)).status).toBe(404);
    expect((await call(app, one, "GET", `/api/posts/${String(post.id)}`)).status).toBe(200);
  });

  test("a scope may be a sql fragment, such as one that matches nothing", async () => {
    const { app } = makeApp(
      {},
      { ...POSTS, scope: (ctx) => (currentUser(ctx)?.name === "Four" ? sql`1 = 0` : undefined) },
    );
    const four = await signUp(app, "Four");
    const five = await signUp(app, "Five");
    const post = await read(await call(app, five, "POST", "/api/posts", { title: "Open", status: "published" }));
    expect((await read(await call(app, four, "GET", "/api/posts"))).total).toBe(0);
    expect((await call(app, four, "GET", `/api/posts/${String(post.id)}`)).status).toBe(404);
    expect((await read(await call(app, five, "GET", "/api/posts"))).total).toBe(1);
  });

  test("scope and assign may be async, such as a lookup of what the user may see (decision 0895)", async () => {
    const lookup = async (ctx: Parameters<NonNullable<BlueprintOptions["scope"]>>[0]) => {
      await Bun.sleep(1);
      return currentUser(ctx)?.id ?? "";
    };
    const { app } = makeApp(
      {},
      {
        ...POSTS,
        scope: async (ctx) => ({ authorId: await lookup(ctx) }),
        assign: async (ctx) => ({ authorId: await lookup(ctx) }),
      },
    );
    const six = await signUp(app, "Six");
    const seven = await signUp(app, "Seven");
    const post = await read(await call(app, six, "POST", "/api/posts", { title: "Async", status: "published" }));
    expect((await read(await call(app, six, "GET", "/api/posts"))).total).toBe(1);
    expect((await read(await call(app, seven, "GET", "/api/posts"))).total).toBe(0);
    expect((await call(app, seven, "GET", `/api/posts/${String(post.id)}`)).status).toBe(404);
    expect((await call(app, six, "PATCH", `/api/posts/${String(post.id)}`, { title: "Changed" })).status).toBe(200);
  });

  test("a scope that throws Unauthorized or fails is answered in JSON", async () => {
    const { app } = makeApp(
      { production: true, site: { url: "https://example.com" }, onError: () => undefined },
      {
        ...POSTS,
        scope: () => {
          throw new Error("database down");
        },
      },
    );
    const one = await signUp(app, "Three");
    const response = await call(app, one, "GET", "/api/posts");
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("database down");
  });
});

describe("overrides", () => {
  const root = mkdtempSync(join(tmpdir(), "whippet-blueprints-"));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("a file in app/api at the same path replaces the generated endpoint", async () => {
    mkdirSync(join(root, "api", "posts"), { recursive: true });
    writeFileSync(join(root, "api", "posts", "[postId].ts"), `export function GET() { return { custom: true }; }\n`);
    const { app } = makeApp({ root, api: "api" });
    const one = await signUp(app, "Four");
    expect(await (await call(app, one, "GET", "/api/posts/1")).json()).toEqual({ custom: true });
    expect((await call(app, one, "GET", "/api/posts")).status).toBe(200);
  });
});

describe("defineBlueprints checks at startup", () => {
  const db = testData({ posts });
  const define = (options: BlueprintOptions) =>
    // Wrong names on purpose: the checks run on what JavaScript callers could pass.
    defineBlueprints({ data: db, models: { posts: options as unknown as BlueprintOptions<typeof posts> } });

  test.each([
    [{ actions: [] }, "list at least one"],
    [{ actions: ["destroy"] }, '"destroy" is not an action'],
    [{ actions: ["list"], fields: ["title"], filters: ["nope"] }, '"nope" is not a column of posts'],
    [{ actions: ["list"], fields: ["title"], sort: ["nope"] }, "blueprints.models.posts.sort"],
    [{ actions: ["list"], fields: ["nope"] }, "blueprints.models.posts.fields"],
    [{ actions: ["create"], fields: ["title"] }, "List them in `writable`"],
    [{ actions: ["create"], fields: ["title"], writable: ["id"] }, '"id" is not a writable column'],
    [{ actions: ["create"], fields: ["title"], writable: ["createdAt"] }, '"createdAt" is not a writable column'],
    [{ actions: ["list"], fields: ["title"], perPage: 0 }, "perPage"],
    [{ actions: ["list"], fields: ["title"], maxPerPage: 5000 }, "maxPerPage"],
    [{ actions: ["list"], fields: ["title"], perPage: 50, maxPerPage: 10 }, "over maxPerPage"],
    // Answered columns are listed, never every column by default (decision 0815).
    [
      { actions: ["list"] },
      'blueprints.models.posts.fields: list answer rows, so list the columns a client may read: fields: ["title", "body", "status"]',
    ],
    [{ actions: ["show", "delete"] }, "show answer rows"],
    [{ actions: ["update"], writable: ["title"] }, "update answer rows"],
    [{ actions: ["create"], writable: ["title"] }, "create answer rows"],
  ])("refuses %j", (options, message) => {
    expect(() => define(options as BlueprintOptions)).toThrow(message);
  });

  test("refuses a key that is not a model of the data object, and JSON filters", () => {
    expect(() => defineBlueprints({ data: db, models: { users: { actions: ["list"] } } as never })).toThrow(
      '"users" is not a model key',
    );
    const withJson = defineModel("things", { columns: { id: t.Integer(), meta: t.Object({ a: t.String() }) } });
    const things = testData({ things: withJson });
    expect(() =>
      defineBlueprints({
        data: things,
        models: { things: { actions: ["list"], fields: ["meta"], filters: ["meta"] } },
      }),
    ).toThrow("JSON column");
  });

  test("a blueprint that only deletes needs no fields; an empty list answers only the key", () => {
    expect(define({ actions: ["delete"] }).plans[0]?.fields).toEqual(["id"]);
    expect(define({ actions: ["list"], fields: [] }).plans[0]?.fields).toEqual(["id"]);
  });

  test("returns a frozen descriptor with a policy named after the key", () => {
    const blueprints = define({ actions: ["list"], fields: ["title"] });
    expect(Object.isFrozen(blueprints)).toBe(true);
    expect(blueprints.plans[0]).toMatchObject({ path: "/api/posts", policy: "posts", perPage: 20, maxPerPage: 100 });
  });
});

describe("reading values", () => {
  const column = (kind: Column["kind"], choices: (string | number)[] = []): Column => ({
    name: "c",
    kind,
    nullable: false,
    optional: false,
    default: undefined,
    choices,
  });

  test.each([
    ["integer", "42", 42],
    ["integer", "4.2", undefined],
    ["number", "4.5", 4.5],
    ["number", " 4", undefined],
    ["number", "Infinity", undefined],
    ["boolean", "true", true],
    ["boolean", "false", false],
    ["boolean", "1", undefined],
    ["uuid", "0F8FAD5B-D9CB-469F-A165-70867728950E", "0f8fad5b-d9cb-469f-a165-70867728950e"],
    ["uuid", "nope", undefined],
    ["string", "hello", "hello"],
    ["string", "x".repeat(1001), undefined],
    ["string", "", undefined],
    ["json", "{}", undefined],
  ] as const)("%s %j", (kind, text, value) => {
    const read = coerce(column(kind), text);
    expect(read.ok ? read.value : undefined).toEqual(value);
  });

  test("choices keep their type, dates become Date", () => {
    expect(coerce(column("choice", [1, 2]), "2")).toEqual({ ok: true, value: 2 });
    expect(coerce(column("date"), "2026-01-02T00:00:00Z")).toEqual({
      ok: true,
      value: new Date("2026-01-02T00:00:00Z"),
    });
    expect(coerce(column("date"), "soon").ok).toBe(false);
  });

  test("a model key that is not a plain name is refused", () => {
    const db = testData({ "bad key": notes });
    expect(() => defineBlueprints({ data: db, models: { "bad key": { actions: ["list"] } } })).toThrow(
      "the key must be",
    );
    // A hand-made object that is not a defineData result.
    const fake = { models: { notes }, notes: {} } as unknown as typeof db;
    expect(() => defineBlueprints({ data: fake, models: { notes: { actions: ["list"] } } as never })).toThrow(
      "is not a model of the data object",
    );
  });
});
