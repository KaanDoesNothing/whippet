/**
 * Models, columns, fragments, factories, fake data and `testData` (decisions 0550, 0551, 0553, 0556, 0557).
 */
import { describe, expect, test } from "bun:test";
import { t } from "elysia";
import { defineForm } from "../../src/forms/index";
import { describeColumn, fromDatabase, sqlDefault, sqlType, toDatabase } from "../../src/data/columns";
import {
  belongsTo,
  createFake,
  defineData,
  defineFactory,
  defineModel,
  defineSeeder,
  hasMany,
  isData,
  modelTopic,
  type InsertOf,
} from "../../src/data/index";
import { isIdentifier, render, sql } from "../../src/data/sql";
import { dispatch, listen, type Listeners } from "../../src/data/events";
import { subscribeTopics } from "../../src/realtime/hub";
import { testData } from "../../src/test/index";
import { models, posts, users } from "./fixtures";

describe("defineModel", () => {
  test("reads columns, flags and relations", () => {
    expect(users.columns.map((column) => column.name)).toEqual([
      "id",
      "email",
      "name",
      "bio",
      "role",
      "active",
      "settings",
      "teamId",
      "createdAt",
      "updatedAt",
      "deletedAt",
    ]);
    expect(users.primaryKey).toBe("id");
    expect(users.relations.posts).toEqual({ kind: "hasMany", target: "posts", foreignKey: "userId" });
    expect(Object.isFrozen(users)).toBe(true);
  });

  test("refuses bad names, keys, indexes and relations", () => {
    expect(() => defineModel("bad name", { columns: { id: t.Integer() } })).toThrow("letters, digits");
    expect(() => defineModel("a", { columns: { "x-y": t.Integer(), id: t.Integer() } })).toThrow("the column");
    expect(() => defineModel("a", { columns: { key: t.Integer() } })).toThrow("no column id");
    expect(() => defineModel("a", { columns: { id: t.Integer(), createdAt: t.Date() }, timestamps: true })).toThrow(
      "sets the flag",
    );
    expect(() => defineModel("a", { columns: { id: t.Integer() }, indexes: [{ columns: ["nope"] }] })).toThrow(
      "not a column",
    );
    expect(() => defineModel("a", { columns: { id: t.Integer() }, indexes: [{ columns: [] }] })).toThrow("no columns");
    expect(() =>
      defineModel("a", { columns: { id: t.Integer() }, indexes: [{ columns: ["id"], name: "bad name" }] }),
    ).toThrow("the index");
    expect(() => defineModel("a", { columns: { id: t.Integer() }, relations: { b: belongsTo("b", "bId") } })).toThrow(
      "lacks",
    );
    expect(() => defineModel("a", { columns: { id: t.BigInt() } })).toThrow("no column can hold");
    expect(() => defineModel("a", { columns: { id: t.Union([t.String(), t.Number()]) } })).not.toThrow();
  });

  test("pick makes a form schema; forms validate with it", async () => {
    const schema = users.pick("email", "name", "role");
    expect(Object.keys(schema.properties)).toEqual(["email", "name", "role"]);
    const form = defineForm(schema);
    const result = await form.parse({ email: "ada@example.com", name: "Ada" });
    expect(result.ok).toBe(true);
    const bad = await form.parse({ email: "", name: "Ada", role: "owner" });
    expect(bad.ok).toBe(false);
    expect(() => users.pick("nope" as never)).toThrow("no column nope");
    expect(Object.keys(users.schema.properties)).toContain("email");
  });

  test("types: insert values leave out keys, nullable and optional columns", () => {
    const least: InsertOf<typeof posts> = { userId: 1, title: "x" };
    const most: InsertOf<typeof posts> = { id: 1, userId: 1, title: "x", score: 2 };
    // @ts-expect-error -- title is required
    const missing: InsertOf<typeof posts> = { userId: 1 };
    expect([least, most, missing]).toHaveLength(3);
  });
});

describe("columns", () => {
  test("kinds, SQL types, defaults and conversions", () => {
    expect(describeColumn("x", t.Numeric()).kind).toBe("number");
    expect(sqlType(describeColumn("x", t.Number()), "sqlite")).toBe("REAL");
    expect(sqlType(describeColumn("x", t.Number()), "postgres")).toBe("DOUBLE PRECISION");
    expect(sqlType(describeColumn("x", t.Boolean()), "postgres")).toBe("BOOLEAN");
    expect(sqlType(describeColumn("x", t.String({ format: "uuid" })), "sqlite")).toBe("TEXT");
    expect(sqlType(describeColumn("x", t.Literal("a")), "sqlite")).toBe("TEXT");
    expect(sqlDefault(describeColumn("x", t.Optional(t.Nullable(t.String({ default: null })))), "sqlite")).toBe("NULL");
    expect(sqlDefault(describeColumn("x", t.Optional(t.String({ default: "it's" }))), "sqlite")).toBe("'it''s'");
    expect(sqlDefault(describeColumn("x", t.Optional(t.Integer({ default: 3 }))), "postgres")).toBe("3");
    expect(sqlDefault(describeColumn("x", t.Optional(t.Boolean({ default: true }))), "sqlite")).toBe("1");
    expect(() => sqlDefault(describeColumn("x", t.Optional(t.Date({ default: new Date() }))), "sqlite")).toThrow(
      "must be a string",
    );
    const date = describeColumn("at", t.Date());
    expect(toDatabase(date, 0, "postgres")).toEqual(new Date(0));
    expect(fromDatabase(date, 0)).toEqual(new Date(0));
    expect(fromDatabase(describeColumn("n", t.Integer()), "12")).toBe(12);
    expect(fromDatabase(describeColumn("b", t.Boolean()), true)).toBe(true);
    expect(fromDatabase(describeColumn("j", t.Object({})), { a: 1 })).toEqual({ a: 1 });
    expect(toDatabase(describeColumn("b", t.Boolean()), false, "postgres")).toBe(false);
  });

  test("fragments render placeholders per dialect", () => {
    const fragment = sql`a = ${1} AND b IN ${[2, 3]} AND ${sql`c = ${4}`}`;
    expect(render(fragment, "sqlite")).toEqual({ text: "a = ? AND b IN (?, ?) AND c = ?", params: [1, 2, 3, 4] });
    expect(render(fragment, "postgres").text).toBe("a = $1 AND b IN ($2, $3) AND c = $4");
    expect(render(sql`x IN ${[]}`, "sqlite").text).toBe("x IN (NULL)");
    expect(isIdentifier("_ok1")).toBe(true);
    expect(isIdentifier("1no")).toBe(false);
  });
});

describe("defineData", () => {
  test("refuses reserved names, duplicate tables, missing targets and a bad url", () => {
    const one = defineModel("one", { columns: { id: t.Integer() } });
    expect(() => defineData({ url: "sqlite://:memory:", models: { sql: one } })).toThrow("cannot be called sql");
    expect(() => defineData({ url: "sqlite://:memory:", models: { a: one, b: one } })).toThrow("two models");
    expect(() => defineData({ url: "sqlite://:memory:", models: { posts } })).toThrow("not among the models");
    const broken = defineModel("teams", { columns: { id: t.Integer() }, relations: { m: hasMany("one", "teamId") } });
    expect(() => defineData({ url: "sqlite://:memory:", models: { broken, one } })).toThrow('no column "teamId"');
    expect(() => defineData({ models: { one } })).toThrow("give a database");
    expect(() => defineData({ url: "mysql://x", models: { one } })).toThrow("give a database");
    expect(() =>
      defineData({ url: "sqlite://:memory:", database: testData({ one }) as never, models: { one } }),
    ).toThrow("not both");
    const db = defineData({ url: "sqlite://:memory:", models: { one } });
    expect(isData(db)).toBe(true);
    expect(db.dialect).toBe("sqlite");
    expect(db.migrations.replaceAll("\\", "/")).toEndWith("app/db/migrations");
    expect(() => db.table(posts as never)).toThrow("not among the models");
  });
});

describe("factories and fake data", () => {
  test("the fake helper is seeded and covers its calls", () => {
    const a = createFake(7);
    const b = createFake(7);
    expect([a.name(), a.email(), a.sentence(3)]).toEqual([b.name(), b.email(), b.sentence(3)]);
    const fake = createFake();
    expect(fake.int(1, 1)).toBe(1);
    expect(fake.float(2, 3)).toBeGreaterThanOrEqual(2);
    expect(typeof fake.bool()).toBe("boolean");
    expect(["x"]).toContain(fake.pick(["x"]));
    expect(() => fake.pick([])).toThrow("at least one");
    expect(fake.firstName()).toMatch(/^[A-Z]/);
    expect(fake.lastName()).toMatch(/^[A-Z]/);
    expect(fake.word()).toMatch(/^[a-z]+$/);
    expect(fake.words(2).split(" ")).toHaveLength(2);
    expect(fake.paragraph(2)).toMatch(/\.$/);
    expect(fake.date(10).getTime()).toBeLessThanOrEqual(Date.now());
    expect(fake.uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(fake.sequence()).toBeGreaterThan(0);
    expect(new Set([fake.email(), fake.email(), fake.email()]).size).toBe(3);
  });

  test("factories make and create rows in testData", async () => {
    const db = testData(models);
    const userFactory = defineFactory(users, (fake, index) => ({
      email: fake.email(),
      name: `User ${index.toString()}`,
      bio: null,
      teamId: null,
    }));
    expect(userFactory.make({ name: "Ada" }).name).toBe("Ada");
    expect(userFactory.makeMany(2)).toHaveLength(2);
    expect(() => userFactory.makeMany(-1)).toThrow("whole number");
    const ada = await userFactory.create(db, { name: "Ada" });
    expect(ada.name).toBe("Ada");
    const many = await userFactory.createMany(db, 3);
    expect(many).toHaveLength(3);
    expect(await db.users.count()).toBe(4);
    const seeder = defineSeeder(async (target) => {
      await userFactory.create(target);
    });
    await seeder(db);
    expect(await db.users.count()).toBe(5);
    expect(testData({ users: defineModel("users", { columns: { id: t.Integer() } }) }).dialect).toBe("sqlite");
  });
});

describe("events", () => {
  test("publishes ids in chunks of 200 and skips empty changes", async () => {
    const listeners: Listeners = new Map();
    const heard: unknown[] = [];
    const stop = subscribeTopics([modelTopic("big")], (message) => heard.push(message.detail));
    const remove = listen(listeners, "big", "updated", () => undefined);
    const ids = Array.from({ length: 450 }, (_, index) => index);
    await dispatch(listeners, { model: "big", event: "updated", ids, rows: [] }, true);
    await dispatch(listeners, { model: "big", event: "updated", ids: [], rows: [] }, true);
    expect(heard.map((detail) => (detail as { ids: number[] }).ids.length)).toEqual([200, 200, 50]);
    remove();
    stop();
  });
});
