/**
 * The data scope in the plugin (decisions 0751 and 0754): each routed request gets its own scope, so the N+1 check
 * counts per request and `expectNoNPlusOne` around `app.handle` reports the request's path.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { expectNoNPlusOne } from "../../src/test/index";
import { freshData } from "./fixtures";

const root = mkdtempSync(join(import.meta.dir, ".project-"));
const db = freshData();
let app: Elysia;

function file(path: string, text: string): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), text);
}

// The route files read the data object from here, so the test owns the database.
Reflect.set(globalThis, "__whippetPerformanceDb", db);
file(
  "app/api/loop.ts",
  `export const GET = async () => {
  const db = Reflect.get(globalThis, "__whippetPerformanceDb");
  for (const user of await db.users.all()) await db.posts.where({ userId: user.id }).all();
  return "looped";
};
`,
);
file(
  "app/api/once.ts",
  `export const GET = async () => {
  const db = Reflect.get(globalThis, "__whippetPerformanceDb");
  const people = await db.users.with("posts").all();
  return String(people.length);
};
`,
);

file(
  "app/api/one.ts",
  `export const GET = async ({ request }: { request: Request }) => {
  const db = Reflect.get(globalThis, "__whippetPerformanceDb");
  const id = Number(new URL(request.url).searchParams.get("id"));
  return (await db.posts.where({ userId: id }).all()).length;
};
`,
);

beforeAll(async () => {
  for (const name of ["Ada", "Bo", "Cy", "Di", "Ed"]) {
    const user = await db.users.insert({ email: `${name}@example.com`, name, bio: null, teamId: null });
    await db.posts.insert({ userId: user.id, title: name });
  }
  app = new Elysia().use(
    whippet({
      secret: "x".repeat(32),
      context: () => Object.create(null) as Context,
      identity: () => "guest",
      production: false,
      root,
      api: "app/api",
    }),
  ) as unknown as Elysia; // The plugin's typed decorations are not needed by these requests.
});

afterAll(() => {
  Reflect.deleteProperty(globalThis, "__whippetPerformanceDb");
  rmSync(root, { recursive: true, force: true });
});

const get = async (path: string): Promise<string> => (await app.handle(new Request(`http://localhost${path}`))).text();

describe("the plugin's data scope", () => {
  test("a server route with a query per row fails expectNoNPlusOne, naming the request", async () => {
    const error = await expectNoNPlusOne(() => get("/api/loop")).catch((caught: unknown) => caught);
    const message = error instanceof Error ? error.message : "";
    expect(message).toContain("SELECT posts ran 5 times with different values in GET /api/loop (posts.userId)");
    expect(message).toContain('db.users.with("posts")');
  });

  test("with(...) passes; requests are counted one by one", async () => {
    expect(await expectNoNPlusOne(() => get("/api/once"))).toBe('"5"');
    // One query in each of six requests is not six in one.
    await expectNoNPlusOne(async () => {
      for (let id = 1; id <= 6; id++) await get(`/api/one?id=${String(id)}`);
    });
  });
});
