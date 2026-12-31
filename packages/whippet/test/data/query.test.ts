/**
 * The query builder over SQLite (decisions 0550 to 0553, 0555).
 */
import { describe, expect, expectTypeOf, test } from "bun:test";
import { subscribeTopics } from "../../src/realtime/hub";
import { ident, sql, type ModelChange, type RowOf } from "../../src/data/index";
import { freshData, users } from "./fixtures";

async function seeded() {
  const db = freshData();
  const team = await db.teams.insert({ name: "Core" });
  const ada = await db.users.insert({ email: "ada@example.com", name: "Ada", bio: null, teamId: team.id });
  const grace = await db.users.insert({ email: "grace@example.com", name: "Grace", role: "admin", teamId: null });
  await db.posts.insertMany([
    { userId: ada.id, title: "Notes" },
    { userId: ada.id, title: "Engines", score: 5 },
    { userId: grace.id, title: "Compilers", score: 9 },
  ]);
  return { db, team, ada, grace };
}

describe("rows", () => {
  test("insert returns the stored row with defaults, timestamps and converted values", async () => {
    const { ada } = await seeded();
    expect(ada).toMatchObject({ id: 1, email: "ada@example.com", role: "member", active: true, bio: null });
    expect(ada.settings).toEqual({ theme: "light" });
    expect(ada.createdAt).toBeInstanceOf(Date);
    expect(ada.deletedAt).toBeNull();
    expectTypeOf(ada).toEqualTypeOf<RowOf<typeof users>>();
    expectTypeOf(ada.role).toEqualTypeOf<"member" | "admin">();
  });

  test("find, where, first, all with options, count, exists", async () => {
    const { db, ada } = await seeded();
    expect((await db.users.find(ada.id))?.name).toBe("Ada");
    expect(await db.users.find(99)).toBeNull();
    expect((await db.users.where({ email: "grace@example.com" }).first())?.role).toBe("admin");
    const names = (await db.users.all({ orderBy: { name: "desc" }, limit: 1, offset: 0 })).map((u) => u.name);
    expect(names).toEqual(["Grace"]);
    expect(await db.users.all({ where: { role: "admin" } })).toHaveLength(1);
    expect(await db.posts.count()).toBe(3);
    expect(await db.posts.where({ score: { gt: 4 } }).exists()).toBe(true);
    expect(await db.posts.where({ score: { gt: 100 } }).exists()).toBe(false);
    expect(await db.users.first()).not.toBeNull();
    expect((await db.users.orderBy("id").offset(1).all()).map((u) => u.name)).toEqual(["Grace"]);
  });

  test("where operators, lists, null and fragments", async () => {
    const { db } = await seeded();
    const titles = async (query: Promise<{ title: string }[]>) => (await query).map((row) => row.title).sort();
    expect(await titles(db.posts.where({ title: ["Notes", "Compilers"] }).all())).toEqual(["Compilers", "Notes"]);
    expect(await titles(db.posts.where({ title: [] }).all())).toEqual([]);
    expect(await titles(db.posts.where({ score: { gte: 5, lte: 9, ne: 9 } }).all())).toEqual(["Engines"]);
    expect(await titles(db.posts.where({ score: { lt: 1, eq: 0 } }).all())).toEqual(["Notes"]);
    expect(await titles(db.posts.where({ title: { in: ["Notes"], notIn: [] } }).all())).toEqual(["Notes"]);
    expect(await titles(db.posts.where({ title: { notIn: ["Notes"], like: "%n%" } }).all())).toEqual(["Engines"]);
    expect(await db.users.where({ teamId: null }).count()).toBe(1);
    expect(await db.users.where({ teamId: { null: false } }).count()).toBe(1);
    expect(await db.users.where({ bio: { null: true } }).count()).toBe(2);
    expect(await db.posts.where(sql`lower(${ident("title")}) = ${"notes"}`).count()).toBe(1);
    expect(await db.users.where({ active: true }).count()).toBe(2);
    expect(await db.users.where({ createdAt: { lte: new Date(Date.now() + 1000) } }).count()).toBe(2);
  });

  test("refuses unknown columns, undefined values, bad operators and bad arguments", async () => {
    const { db } = await seeded();
    // @ts-expect-error -- not a column
    expect(() => db.users.where({ nope: 1 })).toThrow('users has no column "nope"');
    expect(() => db.users.where({ email: undefined } as never)).toThrow("email is undefined");
    // @ts-expect-error -- not an operator
    expect(() => db.posts.where({ score: { near: 1 } })).toThrow("unknown comparison");
    expect(() => db.posts.where({ score: { gt: null } } as never)).toThrow("needs a value");
    // @ts-expect-error -- not a column
    expect(() => db.users.orderBy("nope")).toThrow("no column");
    expect(() => db.users.orderBy("name", "up" as never)).toThrow('"asc" or "desc"');
    expect(() => db.users.where({}).limit(-1)).toThrow("whole number");
    // @ts-expect-error -- not a relation
    expect(() => db.users.with("friends")).toThrow("no relation");
    expect(() => db.users.where("x" as never)).toThrow("object of conditions");
    await expect(db.users.insert({ email: "x@example.com", name: "X", nope: 1 } as never)).rejects.toThrow("no column");
    await expect(db.users.insert("x" as never)).rejects.toThrow("object of column values");
    await expect(db.posts.where({ id: 1 }).update({})).rejects.toThrow("sets no column");
    await expect(db.users.update(1, {})).resolves.toMatchObject({ name: "Ada" });
    await expect(db.tokens.insert({ label: "x", expiresAt: new Date("nope") })).rejects.toThrow("needs a date");
  });

  test("update and delete need a where, and only reads take limit or order", async () => {
    const { db } = await seeded();
    await expect(db.posts.where({}).update({ score: 1 })).resolves.toHaveLength(3);
    await expect(db.users.orderBy("name").update({ bio: "x" })).rejects.toThrow("add a where");
    await expect(db.users.where({ name: "Ada" }).limit(1).delete()).rejects.toThrow("reads only");
    await expect(db.posts.where(sql`1 = 1`).forceDelete()).resolves.toHaveLength(3);
  });

  test("paginate returns the Page shape, clamped", async () => {
    const { db } = await seeded();
    const page = await db.posts.orderBy("id").paginate(2, 2);
    expect(page).toMatchObject({ total: 3, page: 2, pages: 2 });
    expect(page.rows.map((row) => row.title)).toEqual(["Compilers"]);
    expect((await db.posts.paginate(99, 2)).page).toBe(2);
    expect((await db.posts.paginate(Number.NaN)).page).toBe(1);
    expect((await db.posts.where({ title: "none" }).paginate(1)).pages).toBe(1);
    await expect(db.posts.paginate(1, 0)).rejects.toThrow("perPage");
  });

  test("update and delete by key, soft deletes, restore and force delete", async () => {
    const { db, ada, grace } = await seeded();
    const before = ada.updatedAt.getTime();
    await Bun.sleep(2);
    const changed = await db.users.update(ada.id, { bio: "Wrote the first program." });
    expect(changed?.bio).toBe("Wrote the first program.");
    expect(changed?.updatedAt.getTime()).toBeGreaterThan(before);
    expect(await db.users.update(99, { bio: "x" })).toBeNull();
    expect(await db.users.delete(grace.id)).toBe(true);
    expect(await db.users.delete(grace.id)).toBe(false);
    expect(await db.users.find(grace.id)).toBeNull();
    expect(await db.users.count()).toBe(1);
    expect(await db.users.withTrashed().count()).toBe(2);
    expect((await db.users.onlyTrashed().first())?.deletedAt).toBeInstanceOf(Date);
    expect(await db.users.where({ id: grace.id }).restore()).toHaveLength(1);
    expect(await db.users.count()).toBe(2);
    expect(await db.users.where({ id: grace.id }).forceDelete()).toHaveLength(1);
    expect(await db.users.withTrashed().count()).toBe(1);
    await expect(db.posts.where({ id: 1 }).restore()).rejects.toThrow("does not use softDeletes");
    // Grace's post went with her: the foreign key cascades.
    expect(await db.posts.count()).toBe(2);
  });

  test("uuid keys are generated and dates round-trip", async () => {
    const { db } = await seeded();
    const at = new Date("2027-01-01T00:00:00.000Z");
    const token = await db.tokens.insert({ label: "api", expiresAt: at });
    expect(token.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(token.expiresAt).toEqual(at);
    expect((await db.tokens.find(token.id))?.label).toBe("api");
    const given = await db.tokens.insert({
      id: "00000000-0000-4000-8000-000000000000",
      label: "x",
      expiresAt: "2027-02-01" as unknown as Date,
    });
    expect(given.id).toBe("00000000-0000-4000-8000-000000000000");
    expect(await db.tokens.where({ expiresAt: { gt: at } }).count()).toBe(1);
  });

  test("insertMany groups rows by their columns, and empty objects use every default", async () => {
    const { db } = await seeded();
    const rows = await db.posts.insertMany([
      { userId: 1, title: "a" },
      { userId: 1, title: "b", score: 2 },
      { userId: 1, title: "c" },
    ]);
    expect(rows.map((row) => row.title).sort()).toEqual(["a", "b", "c"]);
    expect(await db.teams.insertMany([])).toEqual([]);
  });
});

describe("relations", () => {
  test("with loads hasMany, hasOne and belongsTo in one query each", async () => {
    const { db, ada } = await seeded();
    await db.profiles.insert({ userId: ada.id, website: "https://example.com" });
    const list = await db.users.with("posts", "team", "profile").orderBy("id").all();
    expect(list[0]?.posts.map((post) => post.title)).toEqual(["Notes", "Engines"]);
    expect(list[0]?.team?.name).toBe("Core");
    expect(list[0]?.profile?.website).toBe("https://example.com");
    expect(list[1]?.posts).toHaveLength(1);
    expect(list[1]?.team).toBeNull();
    expect(list[1]?.profile).toBeNull();
    expectTypeOf(list[0]?.posts[0]?.title).toEqualTypeOf<string | undefined>();
    const author = await db.posts.with("author").where({ title: "Compilers" }).first();
    expect(author?.author?.name).toBe("Grace");
    const team = await db.teams.with("members").first();
    expect(team?.members.map((member) => member.name)).toEqual(["Ada"]);
    const page = await db.users.with("posts").paginate(1, 1);
    expect(page.rows[0]?.posts).toHaveLength(2);
  });
});

describe("raw SQL", () => {
  test("db.sql and db.query bind every value", async () => {
    const { db } = await seeded();
    const evil = "x' OR '1'='1";
    expect(await db.sql`SELECT * FROM users WHERE email = ${evil}`).toEqual([]);
    const rows = await db.sql<{ n: number }>`SELECT COUNT(*) AS n FROM posts WHERE id IN ${[1, 2]}`;
    expect(rows[0]?.n).toBe(2);
    expect(await db.query<{ one: number }>(sql`SELECT ${1} AS one`)).toEqual([{ one: 1 }]);
    expect(() => ident("users; DROP TABLE users")).toThrow("letters, digits");
  });
});

describe("transactions and events", () => {
  test("listeners run after commit, publish ids only, and rollbacks drop events", async () => {
    const { db } = await seeded();
    const changes: ModelChange[] = [];
    const published: unknown[] = [];
    const stopHub = subscribeTopics(["model:users", "model:tokens"], (message) => published.push(message.detail));
    const stop = db.users.on("created", (change) => {
      changes.push(change);
    });
    db.users.on("deleted", (change) => {
      changes.push(change);
    });
    await db.transaction(async (tx) => {
      const user = await tx.users.insert({ email: "linus@example.com", name: "Linus" });
      expect(changes).toHaveLength(0);
      await expect(
        tx.transaction(async (inner) => {
          await inner.users.insert({ email: "ken@example.com", name: "Ken" });
          throw new Error("undo the savepoint");
        }),
      ).rejects.toThrow("undo the savepoint");
      return user;
    });
    expect(changes.map((change) => change.ids)).toEqual([[3]]);
    expect(changes[0]?.rows[0]).toMatchObject({ name: "Linus" });
    expect(published).toEqual([{ event: "created", ids: [3] }]);
    await expect(
      db.transaction(async (tx) => {
        await tx.users.insert({ email: "rolled@example.com", name: "Rolled" });
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    expect(await db.users.where({ email: "rolled@example.com" }).first()).toBeNull();
    expect(await db.users.where({ email: "ken@example.com" }).first()).toBeNull();
    expect(changes).toHaveLength(1);
    await db.users.delete(3);
    expect(changes.at(-1)?.event).toBe("deleted");
    stop();
    await db.users.insert({ email: "after@example.com", name: "After" });
    expect(changes).toHaveLength(2);
    // tokens turned publishing off.
    await db.tokens.insert({ label: "quiet", expiresAt: new Date() });
    expect(published.some((detail) => JSON.stringify(detail).includes("quiet"))).toBe(false);
    expect(published.filter((detail) => JSON.stringify(detail).includes("email"))).toEqual([]);
    stopHub();
  });

  test("queries from outside wait for an open transaction", async () => {
    const { db } = await seeded();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tx = db.transaction(async (inner) => {
      await inner.posts.insert({ userId: 1, title: "inside" });
      await held;
    });
    const outside = db.posts.count();
    await Bun.sleep(5);
    release();
    await tx;
    expect(await outside).toBe(4);
  });
});
