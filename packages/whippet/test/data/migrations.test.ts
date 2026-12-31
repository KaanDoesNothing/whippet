/**
 * Generated migrations, rollback, fresh and seed through `whippet make:migration` and `whippet db` (decision 0554,
 * 0556), on SQLite in temporary projects.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { t } from "elysia";
import { main } from "../../src/cli";
import { defineDatabase } from "../../src/db/index";
import { rollback, splitMigration } from "../../src/db/migrations";
import { belongsTo, defineModel, hasMany } from "../../src/data/index";
import {
  diffSnapshots,
  migrationText,
  readSnapshot,
  snapshotOf,
  SNAPSHOT_FILE,
  writeSnapshot,
} from "../../src/data/schema";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const src = (path: string) => JSON.stringify(join(import.meta.dir, "../../src", path));

/** A project whose app/db.ts exports defineData over the models file it is given. */
function project(models: string): string {
  const root = mkdtempSync(join(tmpdir(), "whippet-data-"));
  dirs.push(root);
  mkdirSync(join(root, "app/db"), { recursive: true });
  writeFileSync(join(root, "app/models.ts"), models);
  writeFileSync(
    join(root, "app/db.ts"),
    `import { defineData } from ${src("data/index.ts")};\n` +
      `import { defineDatabase } from ${src("db/index.ts")};\n` +
      `import * as models from "./models";\n` +
      `export default defineData({ database: defineDatabase({ path: "data/app.sqlite", root: ${JSON.stringify(root)}, migrate: "manual" }), models: { ...models } });\n`,
  );
  return root;
}

/** Rewrites the models file and forgets the loaded modules, as a new `whippet` process would. */
function models(root: string, text: string): void {
  writeFileSync(join(root, "app/models.ts"), text);
  for (const name of ["app/db.ts", "app/models.ts"]) Reflect.deleteProperty(require.cache, join(root, name));
}

async function cli(root: string, ...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(args, { cwd: root, stdout: (text) => out.push(text), stderr: (text) => err.push(text) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

const t1 = `import { t } from ${JSON.stringify(Bun.resolveSync("elysia", import.meta.dir))};
import { belongsTo, defineModel, hasMany } from ${src("data/index.ts")};
export const users = defineModel("users", {
  columns: { id: t.Integer(), email: t.String(), name: t.String() },
  timestamps: true,
  indexes: [{ columns: ["email"], unique: true }],
  relations: { posts: hasMany("posts", "userId") },
});
export const posts = defineModel("posts", {
  columns: { id: t.Integer(), userId: t.Integer(), title: t.String() },
  relations: { author: belongsTo("users", "userId", { onDelete: "cascade" }) },
});
`;

describe("whippet make:migration and whippet db", () => {
  test("creates, alters, rolls back, refreshes and seeds", async () => {
    const root = project(t1);
    let run = await cli(root, "make:migration");
    expect(run.code).toBe(0);
    expect(run.out).toContain("app/db/migrations/0001-create-users-posts.sql");
    const dir = join(root, "app/db/migrations");
    const first = readFileSync(join(dir, "0001-create-users-posts.sql"), "utf8");
    expect(first).toContain('CREATE TABLE "users"');
    expect(first.indexOf('CREATE TABLE "users"')).toBeLessThan(first.indexOf('CREATE TABLE "posts"'));
    expect(first).toContain('REFERENCES "users" ("id") ON DELETE CASCADE');
    expect(first).toContain('CREATE UNIQUE INDEX "users_email_unique"');
    expect(first).toContain('CREATE INDEX "posts_userId_index"');
    expect(splitMigration(first).down).toContain('DROP TABLE "posts"');
    expect(readdirSync(dir)).toContain(SNAPSHOT_FILE);

    run = await cli(root, "make:migration");
    expect(run.out).toContain("nothing to write");

    run = await cli(root, "db", "migrate");
    expect(run.out).toContain("applied 1 migration");

    models(root, t1.replace("name: t.String() }", "name: t.String(), bio: t.Nullable(t.String()) }"));
    run = await cli(root, "make:migration", "add", "bio");
    expect(run.code).toBe(0);
    const second = readFileSync(join(dir, "0002-add-bio.sql"), "utf8");
    expect(second).toContain('ALTER TABLE "users" ADD COLUMN "bio" TEXT;');
    // Dropping the column on the way down rebuilds the table on SQLite.
    expect(second).toContain("-- whippet:rebuild");
    run = await cli(root, "db", "migrate");
    expect(run.code).toBe(0);

    const database = defineDatabase({ path: "data/app.sqlite", root, migrate: "manual" });
    database.run("INSERT INTO users (email, name, bio, createdAt, updatedAt) VALUES ('a@x', 'A', 'b', 'x', 'x')");
    database.run("INSERT INTO posts (userId, title) VALUES (1, 'kept')");
    database.close();

    // Making name nullable changes a column: SQLite rebuilds the table and keeps the rows.
    models(root, t1.replace("name: t.String() }", "name: t.Nullable(t.String()), bio: t.Nullable(t.String()) }"));
    run = await cli(root, "make:migration");
    expect(run.out).toContain("change column users.name");
    const third = readdirSync(dir).find((name) => name.startsWith("0003-")) ?? "";
    expect(readFileSync(join(dir, third), "utf8")).toContain('ALTER TABLE "_whippet_new_users" RENAME TO "users"');
    run = await cli(root, "db", "migrate");
    expect(run.code).toBe(0);
    const reopened = defineDatabase({ path: "data/app.sqlite", root, migrate: "manual" });
    expect(reopened.all("SELECT title FROM posts")).toEqual([{ title: "kept" }]);
    reopened.close();

    run = await cli(root, "db", "rollback", "--steps", "2");
    expect(run.out).toContain("rolled back 2 migrations");
    run = await cli(root, "db", "status");
    expect(run.out).toContain("2 pending");
    const after = defineDatabase({ path: "data/app.sqlite", root, migrate: "manual" });
    expect(
      after.all("SELECT name FROM pragma_table_info('users')").map((row) => (row as { name: string }).name),
    ).not.toContain("bio");
    // The cascade did not fire during the rebuild: the post is still there.
    expect(after.all("SELECT title FROM posts")).toEqual([{ title: "kept" }]);
    after.close();

    writeFileSync(
      join(root, "app/db/seed.ts"),
      `import { defineSeeder, defineFactory } from ${src("data/index.ts")};\n` +
        `import { users } from "../models";\n` +
        `const factory = defineFactory(users, (fake) => ({ email: fake.email(), name: fake.name(), bio: null }));\n` +
        `export default defineSeeder(async (db) => { await factory.createMany(db, 3); });\n`,
    );
    run = await cli(root, "db", "fresh");
    expect(run.out).toContain("applied 3 migrations");
    run = await cli(root, "db", "seed");
    expect(run.err).toBe("");
    expect(run.out).toContain("seeded");
    const seeded = defineDatabase({ path: "data/app.sqlite", root, migrate: "manual" });
    expect(seeded.get<{ n: number }>("SELECT COUNT(*) AS n FROM users")?.n).toBe(3);
    seeded.close();
  });

  test("usage errors and refusals", async () => {
    const root = project(t1);
    expect((await cli(root, "db", "rollback")).out).toContain("nothing to roll back");
    expect((await cli(root, "db", "status", "--force")).code).toBe(2);
    expect((await cli(root, "db", "migrate", "--steps", "2")).code).toBe(2);
    expect((await cli(root, "db", "rollback", "--steps", "0")).code).toBe(2);
    expect((await cli(root, "db", "status", "--ts")).code).toBe(2);
    expect((await cli(root, "db", "seed")).err).toContain("no seeder");
    expect((await cli(root, "make:migration", "--nope")).code).toBe(2);
    writeFileSync(join(root, "app/db/seed.ts"), "export default 1;\n");
    expect((await cli(root, "db", "seed")).err).toContain("must export default defineSeeder");
    const old = Bun.env.NODE_ENV;
    Bun.env.NODE_ENV = "production";
    try {
      expect((await cli(root, "db", "fresh")).err).toContain("--force");
    } finally {
      if (old === undefined) delete Bun.env.NODE_ENV;
      else Bun.env.NODE_ENV = old;
    }
    const plain = mkdtempSync(join(tmpdir(), "whippet-data-"));
    dirs.push(plain);
    mkdirSync(join(plain, "app"), { recursive: true });
    writeFileSync(
      join(plain, "app/db.ts"),
      `import { defineDatabase } from ${src("db/index.ts")};\nexport default defineDatabase({ path: ":memory:" });\n`,
    );
    expect((await cli(plain, "make:migration")).err).toContain("defineData");
    expect((await cli(plain, "db", "seed")).err).toContain("seed needs");
    expect((await cli(plain, "db", "fresh")).out).toContain("applied 0 migrations");
    expect((await cli(plain, "db", "rollback")).out).toContain("nothing to roll back");
    expect((await cli(mkdtempSync(join(tmpdir(), "whippet-data-")), "make:migration")).err).toContain("no database");
  });
});

describe("rollback refusals", () => {
  test("a migration without a down part, a TypeScript one, and a missing file", () => {
    const root = mkdtempSync(join(tmpdir(), "whippet-data-"));
    dirs.push(root);
    const dir = join(root, "m");
    mkdirSync(dir);
    writeFileSync(join(dir, "0001-a.sql"), "CREATE TABLE a (id INTEGER);");
    writeFileSync(
      join(dir, "0002-b.ts"),
      'export function up(db: any) { db.run("CREATE TABLE b (id INTEGER)"); }\nexport function down(db: any) { db.run("DROP TABLE b"); }\n',
    );
    writeFileSync(join(dir, "0003-c.ts"), 'export function up(db: any) { db.run("CREATE TABLE c (id INTEGER)"); }\n');
    const db = defineDatabase({ path: ":memory:", migrations: dir, migrate: "manual" });
    expect(db.migrate()).toEqual(["0001-a", "0002-b", "0003-c"]);
    expect(() => db.rollback()).toThrow("no down(db) export");
    rmSync(join(dir, "0003-c.ts"));
    expect(() => db.rollback()).toThrow("file is gone");
    expect(() => rollback(db.sqlite, dir, 0)).toThrow("whole number");
    db.sqlite.run("DELETE FROM _whippet_migrations WHERE id = '0003-c'");
    expect(db.rollback()).toEqual(["0002-b"]);
    expect(() => db.rollback()).toThrow('no "-- whippet:down" section');
    db.close();
  });
});

describe("snapshots and diffs", () => {
  const a = defineModel("a", {
    columns: {
      id: t.String({ format: "uuid" }),
      kind: t.Optional(t.UnionEnum(["x", "y"])),
      on: t.Optional(t.Boolean({ default: false })),
      data: t.Optional(t.Array(t.String(), { default: [] })),
      at: t.Date(),
    },
  });
  const b = defineModel("b", {
    columns: { id: t.Integer(), aId: t.Nullable(t.String()) },
    relations: { a: belongsTo("a", "aId", { onDelete: "set null" }) },
  });
  const aHas = defineModel("a", { columns: { id: t.Integer() }, relations: { bs: hasMany("b", "aId") } });

  test("postgres types, identity keys, checks and defaults", () => {
    const text = migrationText({ version: 1, dialect: "postgres", tables: {} }, snapshotOf([a, b], "postgres"))?.text;
    expect(text).toContain('"id" UUID PRIMARY KEY NOT NULL');
    expect(text).toContain('"id" INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY');
    expect(text).toContain(`"kind" TEXT NOT NULL DEFAULT 'x' CONSTRAINT "a_kind_check" CHECK ("kind" IN ('x', 'y'))`);
    expect(text).toContain('"on" BOOLEAN NOT NULL DEFAULT FALSE');
    expect(text).toContain(`"data" JSONB NOT NULL DEFAULT '[]'::jsonb`);
    expect(text).toContain('"at" TIMESTAMPTZ NOT NULL');
    expect(text).toContain("ON DELETE SET NULL");
    expect(snapshotOf([a], "sqlite").tables.a?.columns.on?.default).toBe("0");
  });

  test("postgres alters columns in place", () => {
    const before = snapshotOf([a, b], "postgres");
    const a2 = defineModel("a", {
      columns: {
        id: t.String({ format: "uuid" }),
        kind: t.Nullable(t.UnionEnum(["x", "y", "z"])),
        on: t.Optional(t.Boolean({ default: true })),
        at: t.Nullable(t.String()),
        note: t.String(),
      },
      indexes: [{ columns: ["note"] }],
    });
    const b2 = defineModel("b", { columns: { id: t.Integer(), aId: t.Nullable(t.String()) } });
    const change = diffSnapshots(before, snapshotOf([a2, b2], "postgres"));
    const text = change.statements.join("\n");
    expect(text).toContain('ALTER TABLE "a" DROP COLUMN "data";');
    expect(text).toContain('ALTER TABLE "a" ADD COLUMN "note" TEXT NOT NULL;');
    expect(text).toContain("-- review: a.note is NOT NULL without a default");
    expect(text).toContain('ALTER TABLE "a" ALTER COLUMN "at" TYPE TEXT USING "at"::TEXT;');
    expect(text).toContain('ALTER TABLE "a" ALTER COLUMN "at" DROP NOT NULL;');
    expect(text).toContain('ALTER TABLE "a" ALTER COLUMN "on" SET DEFAULT TRUE;');
    expect(text).toContain('ALTER TABLE "a" ALTER COLUMN "kind" DROP DEFAULT;');
    expect(text).toContain("ADD CONSTRAINT \"a_kind_check\" CHECK (\"kind\" IN ('x', 'y', 'z'))");
    expect(text).toContain('ALTER TABLE "b" DROP CONSTRAINT "b_aId_fkey";');
    expect(text).toContain('DROP INDEX "b_aId_index";');
    expect(text).toContain('CREATE INDEX "a_note_index" ON "a" ("note");');
    expect(text).toContain("for a rename, use RENAME COLUMN");
    const back = diffSnapshots(snapshotOf([a2, b2], "postgres"), before).statements.join("\n");
    expect(back).toContain('ALTER TABLE "b" ADD CONSTRAINT "b_aId_fkey" FOREIGN KEY');
    expect(back).toContain('ALTER TABLE "a" ALTER COLUMN "kind" SET DEFAULT');
    expect(back).toContain('ALTER TABLE "a" ALTER COLUMN "at" SET NOT NULL;');
    const keyed = diffSnapshots(snapshotOf([aHas, b2], "postgres"), snapshotOf([a2, b2], "postgres"));
    expect(keyed.summary).toContain("change primary key of a");
    const dropped = diffSnapshots(before, snapshotOf([b2], "postgres"));
    expect(dropped.statements).toContain('DROP TABLE "a";');
  });

  test("sqlite index-only changes stay in place, and snapshots are checked", () => {
    const one = defineModel("n", { columns: { id: t.Integer(), x: t.String() } });
    const two = defineModel("n", {
      columns: { id: t.Integer(), x: t.String() },
      indexes: [{ columns: ["x"], name: "n_x" }],
    });
    const change = diffSnapshots(snapshotOf([one], "sqlite"), snapshotOf([two], "sqlite"));
    expect(change).toEqual({
      statements: ['CREATE INDEX "n_x" ON "n" ("x");'],
      summary: ["change indexes of n"],
      rebuild: false,
    });
    const root = mkdtempSync(join(tmpdir(), "whippet-data-"));
    dirs.push(root);
    expect(readSnapshot(root, "sqlite").tables).toEqual({});
    writeSnapshot(root, snapshotOf([one], "sqlite"));
    expect(() => readSnapshot(root, "postgres")).toThrow("start a new folder");
    writeFileSync(join(root, SNAPSHOT_FILE), "{}");
    expect(() => readSnapshot(root, "sqlite")).toThrow("not a snapshot");
    expect(() => snapshotOf([b], "sqlite")).toThrow("not among the models");
  });
});
