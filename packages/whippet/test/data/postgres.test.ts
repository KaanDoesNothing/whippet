/**
 * The data layer against a real Postgres (decision 0552). It runs only when WHIPPET_TEST_POSTGRES_URL names a
 * database the test may empty, for example `postgres://postgres:postgres@localhost:5432/whippet_test`.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineData } from "../../src/data/index";
import { migrationText, snapshotOf } from "../../src/data/schema";
import { models } from "./fixtures";

const url = Bun.env.WHIPPET_TEST_POSTGRES_URL;
const reason = "skipped: set WHIPPET_TEST_POSTGRES_URL to a Postgres database this test may empty";
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe(url === undefined || url === "" ? `postgres (${reason})` : "postgres", () => {
  test.skipIf(url === undefined || url === "")("migrates, queries, relations, transactions and rollback", async () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-pg-"));
    dirs.push(dir);
    const change = migrationText(
      { version: 1, dialect: "postgres", tables: {} },
      snapshotOf(Object.values(models), "postgres"),
    );
    writeFileSync(join(dir, "0001-create.sql"), change?.text ?? "");
    const db = defineData({ url: url ?? "", migrations: dir, models });
    try {
      await db.fresh();
      expect((await db.status()).map((row) => row.state)).toEqual(["applied"]);
      const team = await db.teams.insert({ name: "Core" });
      const ada = await db.users.insert({ email: "ada@example.com", name: "Ada", bio: null, teamId: team.id });
      expect(ada).toMatchObject({ id: 1, role: "member", active: true, settings: { theme: "light" } });
      expect(ada.createdAt).toBeInstanceOf(Date);
      await db.posts.insertMany([
        { userId: ada.id, title: "Notes" },
        { userId: ada.id, title: "Engines", score: 5 },
      ]);
      const loaded = await db.users.with("posts", "team").first();
      expect(loaded?.posts.map((post) => post.title)).toEqual(["Notes", "Engines"]);
      expect(loaded?.team?.name).toBe("Core");
      expect((await db.posts.orderBy("id").paginate(2, 1)).rows[0]?.title).toBe("Engines");
      expect(await db.posts.where({ score: { gt: 1 } }).count()).toBe(1);
      const token = await db.tokens.insert({ label: "api", expiresAt: new Date("2027-01-01T00:00:00Z") });
      expect((await db.tokens.find(token.id))?.expiresAt).toEqual(new Date("2027-01-01T00:00:00Z"));
      await expect(
        db.transaction(async (tx) => {
          await tx.teams.insert({ name: "Gone" });
          throw new Error("rolled back");
        }),
      ).rejects.toThrow("rolled back");
      expect(await db.teams.count()).toBe(1);
      expect(await db.users.delete(ada.id)).toBe(true);
      expect(await db.users.withTrashed().count()).toBe(1);
      expect(await db.sql`SELECT 1 AS one`).toEqual([{ one: 1 }]);
      expect(await db.rollback()).toEqual(["0001-create"]);
    } finally {
      await db.close();
    }
  });
});
