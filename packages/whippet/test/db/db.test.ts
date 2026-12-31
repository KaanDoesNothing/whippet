/**
 * `whippet-lang/db` and `whippet db` with temporary databases (decision 0457).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runDbCommand } from "../../src/cli/db";
import { defineDatabase } from "../../src/db/index";
import { listMigrations, newMigration } from "../../src/db/migrations";

const dirs: string[] = [];
function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "whippet-db-"));
  dirs.push(dir);
  mkdirSync(join(dir, "app/db/migrations"), { recursive: true });
  return dir;
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const write = (root: string, name: string, text: string) => {
  writeFileSync(join(root, "app/db/migrations", name), text);
};

function capture(root: string) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: { cwd: root, stdout: (text: string) => out.push(text), stderr: (text: string) => err.push(text) },
    out,
    err,
  };
}

describe("defineDatabase", () => {
  test("opens on first use, migrates in development, and queries", () => {
    const root = project();
    write(
      root,
      "0001-create-notes.sql",
      "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL);\nCREATE INDEX notes_text ON notes (text);",
    );
    write(
      root,
      "0002-seed.ts",
      'import type { Database } from "bun:sqlite";\nexport function up(db: Database) { db.run("INSERT INTO notes (text) VALUES (\'first\')"); }\n',
    );
    const db = defineDatabase({ path: "data/app.sqlite", root });
    expect(readdirSync(root)).not.toContain("data");
    expect(db.all<{ text: string }>("SELECT text FROM notes")).toEqual([{ text: "first" }]);
    const { lastInsertRowid } = db.run("INSERT INTO notes (text) VALUES (?)", "second");
    expect(db.get<{ text: string }>("SELECT text FROM notes WHERE id = $id", { id: Number(lastInsertRowid) })).toEqual({
      text: "second",
    });
    expect(db.get("SELECT * FROM notes WHERE id = 99")).toBeNull();
    expect(() =>
      db.transaction(() => {
        db.run("INSERT INTO notes (text) VALUES ('rolled back')");
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(db.all("SELECT * FROM notes")).toHaveLength(2);
    expect(db.status().map((row) => row.state)).toEqual(["applied", "applied"]);
    expect(db.sqlite.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    db.close();
  });

  test("manual mode waits for migrate(); a failing migration rolls back and names itself", () => {
    const root = project();
    write(root, "0001-a.sql", "CREATE TABLE a (id INTEGER);");
    write(root, "0002-b.sql", "CREATE TABLE b (id INTEGER); INSERT INTO nowhere VALUES (1);");
    const db = defineDatabase({ path: ":memory:", root, migrate: "manual" });
    expect(db.status().map((row) => row.state)).toEqual(["pending", "pending"]);
    expect(() => db.migrate()).toThrow("0002-b failed and was rolled back");
    expect(db.status().map((row) => row.state)).toEqual(["applied", "pending"]);
    expect(db.all("SELECT name FROM sqlite_master WHERE name = 'b'")).toEqual([]);
  });

  test("reports edited and missing migrations", () => {
    const root = project();
    write(root, "0001-a.sql", "CREATE TABLE a (id INTEGER);");
    write(root, "0002-b.sql", "CREATE TABLE b (id INTEGER);");
    const db = defineDatabase({ path: "x.sqlite", root, migrate: "always" });
    expect(db.migrate()).toEqual([]);
    write(root, "0001-a.sql", "CREATE TABLE a (id INTEGER, more TEXT);");
    rmSync(join(root, "app/db/migrations/0002-b.sql"));
    expect(db.status().map((row) => [row.id, row.state])).toEqual([
      ["0001-a", "changed"],
      ["0002-b", "missing"],
    ]);
    db.close();
  });

  test("migration names are strict", () => {
    const root = project();
    write(root, "1-a.sql", "");
    expect(() => listMigrations(join(root, "app/db/migrations"))).toThrow("is not a migration name");
    rmSync(join(root, "app/db/migrations/1-a.sql"));
    write(root, "0001-a.sql", "");
    write(root, "0001-b.sql", "");
    expect(() => listMigrations(join(root, "app/db/migrations"))).toThrow("share the number 0001");
    expect(listMigrations(join(root, "nowhere"))).toEqual([]);
    write(root, "0002-c.ts", "export const nothing = 1;");
    rmSync(join(root, "app/db/migrations/0001-b.sql"));
    const db = defineDatabase({ path: ":memory:", root, migrate: "manual" });
    expect(() => db.migrate()).toThrow("must export function up(db)");
  });

  test("newMigration numbers files", () => {
    const root = project();
    const dir = join(root, "app/db/migrations");
    expect(newMigration(dir, "Create users!")).toEndWith("0001-create-users.sql");
    expect(newMigration(dir, "backfill", "ts")).toEndWith("0002-backfill.ts");
    expect(() => newMigration(dir, "  ")).toThrow("give the migration a name");
  });
});

describe("whippet db", () => {
  test("new, status and migrate", async () => {
    const root = project();
    writeFileSync(
      join(root, "app/db.ts"),
      `import { defineDatabase } from ${JSON.stringify(join(import.meta.dir, "../../src/db/index.ts"))};\n` +
        `export default defineDatabase({ path: "data/app.sqlite", root: ${JSON.stringify(root)}, migrate: "manual" });\n`,
    );
    let run = capture(root);
    expect(await runDbCommand(["new", "create", "notes"], run.io)).toBe(0);
    expect(run.out).toEqual(["whippet db: created app/db/migrations/0001-create-notes.sql"]);
    write(root, "0001-create-notes.sql", "CREATE TABLE notes (id INTEGER);");

    run = capture(root);
    expect(await runDbCommand(["status"], run.io)).toBe(0);
    expect(run.out.at(-1)).toBe("whippet db: 1 migrations, 1 pending.");
    run = capture(root);
    expect(await runDbCommand(["migrate", "--root", root], run.io)).toBe(0);
    expect(run.out).toEqual(["whippet db: applied 1 migration:\n  0001-create-notes"]);
    run = capture(root);
    expect(await runDbCommand(["migrate"], run.io)).toBe(0);
    expect(run.out).toEqual(["whippet db: nothing to migrate."]);

    write(root, "0001-create-notes.sql", "CREATE TABLE notes (id INTEGER, text TEXT);");
    run = capture(root);
    expect(await runDbCommand(["status"], run.io)).toBe(1);
    expect(run.out.at(-1)).toContain("1 changed or missing");
  });

  test("usage errors exit 2", async () => {
    const root = project();
    let run = capture(root);
    expect(await runDbCommand([], run.io)).toBe(2);
    expect(run.err[0]).toStartWith("whippet db: name a command.");
    run = capture(root);
    expect(await runDbCommand(["drop"], run.io)).toBe(2);
    run = capture(root);
    expect(await runDbCommand(["status", "--force"], run.io)).toBe(2);
    run = capture(root);
    expect(await runDbCommand(["status"], run.io)).toBe(2);
    expect(run.err[0]).toContain("create app/db.ts");
    run = capture(root);
    expect(await runDbCommand(["new", "first"], run.io)).toBe(0);
    run = capture(root);
    expect(await runDbCommand(["new", "--root"], run.io)).toBe(2);
    writeFileSync(join(root, "app/db.ts"), "export default 42;\n");
    run = capture(root);
    expect(await runDbCommand(["migrate"], run.io)).toBe(2);
    expect(run.err[0]).toContain("must export default defineDatabase");
  });
});
