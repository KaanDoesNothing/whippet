/**
 * The asynchronous migrator used for Postgres (decision 0554), driven here by a SQLite driver: the runner's SQL
 * (`$1` placeholders, its own table) is valid on both. Only the catalog query of `fresh` is answered by hand.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineDatabase } from "../../src/db/index";
import { sqliteDriver, type Driver } from "../../src/data/driver";
import { postgresMigrator } from "../../src/data/migrator";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "whippet-migrator-"));
  dirs.push(dir);
  mkdirSync(dir, { recursive: true });
  const database = defineDatabase({ path: ":memory:", migrations: dir, migrate: "manual" });
  const inner = sqliteDriver(database);
  const driver: Driver = {
    ...inner,
    all: (text, params) =>
      text.includes("pg_tables")
        ? inner.all("SELECT name AS tablename FROM sqlite_master WHERE type = 'table'", [])
        : inner.all(text, params),
    // SQLite drops a table without Postgres's CASCADE.
    transaction: (fn) =>
      inner.transaction((tx) => fn({ ...tx, exec: (text) => tx.exec(text.replace(" CASCADE", "")) })),
  };
  return { dir, database, migrator: postgresMigrator(driver, dir) };
}

describe("postgresMigrator", () => {
  test("migrates, reports, rolls back and refreshes", async () => {
    const { dir, database, migrator } = setup();
    writeFileSync(join(dir, "0001-a.sql"), "CREATE TABLE a (id INTEGER);\n-- whippet:down\nDROP TABLE a;\n");
    writeFileSync(join(dir, "0002-note.sql"), "-- only a comment\n-- whippet:down\n-- nothing\n");
    writeFileSync(
      join(dir, "0003-b.ts"),
      'export async function up(db) { await db.exec("CREATE TABLE b (id INTEGER)"); }\n' +
        'export async function down(db) { await db.exec("DROP TABLE b"); }\n',
    );
    expect(await migrator.migrate()).toEqual(["0001-a", "0002-note", "0003-b"]);
    expect(await migrator.migrate()).toEqual([]);
    expect((await migrator.status()).map((row) => row.state)).toEqual(["applied", "applied", "applied"]);
    expect(await migrator.rollback(2)).toEqual(["0003-b", "0002-note"]);
    expect((await migrator.status()).map((row) => row.state)).toEqual(["applied", "pending", "pending"]);
    expect(await migrator.fresh()).toEqual(["0001-a", "0002-note", "0003-b"]);
    expect(database.all("SELECT COUNT(*) AS n FROM a")).toEqual([{ n: 0 }]);
  });

  test("refuses what it cannot run or undo", async () => {
    const { dir, migrator } = setup();
    await expect(migrator.rollback(0)).rejects.toThrow("whole number");
    writeFileSync(join(dir, "0001-a.sql"), "CREATE TABLE a (id INTEGER);");
    writeFileSync(join(dir, "0002-b.ts"), "export const nothing = 1;\n");
    await expect(migrator.migrate()).rejects.toThrow("must export function up");
    const states = (await migrator.status()).map((row) => [row.id, row.state]);
    expect(states).toEqual([
      ["0001-a", "applied"],
      ["0002-b", "pending"],
    ]);
    await expect(migrator.rollback(1)).rejects.toThrow('no "-- whippet:down" section');
    rmSync(join(dir, "0001-a.sql"));
    await expect(migrator.rollback(1)).rejects.toThrow("file is gone");
    writeFileSync(join(dir, "0001-a.sql"), "CREATE TABLE a (id INTEGER);\n-- whippet:down\nDROP TABLE nope;\n");
    await expect(migrator.rollback(1)).rejects.toThrow("failed and was rolled back");
    // A new name: the module of 0002-b is already loaded.
    rmSync(join(dir, "0002-b.ts"));
    writeFileSync(join(dir, "0002-c.ts"), 'export function up() { throw new Error("boom"); }\n');
    await expect(migrator.migrate()).rejects.toThrow("0002-c failed and was rolled back");
  });
});
