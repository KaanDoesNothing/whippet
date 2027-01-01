/**
 * A database defined in a project resolves its file and migrations against the project the framework loads, not
 * the working directory (decision 0886): `bun test` run from a monorepo's root used to find no migrations and
 * create the file elsewhere.
 */
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig } from "../../src/config";
import { defineDatabase } from "../../src/db/index";
import { importInProject, projectRoot } from "../../src/db/root";

const DB = JSON.stringify(pathToFileURL(join(import.meta.dir, "../../src/db/index.ts")).href);
const root = mkdtempSync(join(tmpdir(), "whippet-db-root-"));

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(files: Readonly<Record<string, string>>): void {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
}

test("loadConfig names the project before the config imports the database", async () => {
  write({
    "app/db/migrations/0001-notes.sql": "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL);\n",
    "app/db.ts": `import { defineDatabase } from ${DB};\nexport const database = defineDatabase({ path: "data/app.sqlite" });\n`,
    "whippet.config.ts": `import { database } from "./app/db.ts";\nexport { database };\nexport default { secret: "x".repeat(32) };\n`,
  });
  // The test runs from the package folder, which has no app/db/migrations.
  expect(process.cwd()).not.toBe(root);
  await loadConfig(root);
  const module: unknown = await import(pathToFileURL(join(root, "app/db.ts")).href);
  const database = Reflect.get(module as object, "database") as ReturnType<typeof defineDatabase>;
  expect(database.paths.database).toBe(join(root, "data/app.sqlite"));
  expect(database.paths.migrations).toBe(join(root, "app/db/migrations"));
  database.run("INSERT INTO notes (text) VALUES (?)", "migrated");
  expect(database.get<{ text: string }>("SELECT text FROM notes")?.text).toBe("migrated");
  database.close();
});

test("an explicit root still wins, and the project is forgotten after its imports", async () => {
  const other = join(tmpdir(), "elsewhere");
  await importInProject(root, () => {
    expect(defineDatabase({ path: "x.sqlite", root: other }).paths.database).toBe(join(other, "x.sqlite"));
    expect(defineDatabase({ path: "x.sqlite" }).paths.database).toBe(join(root, "x.sqlite"));
    return Promise.resolve();
  });
  expect(projectRoot()).toBeNull();
  expect(defineDatabase({ path: "x.sqlite" }).paths.database).toBe(join(process.cwd(), "x.sqlite"));
  await expect(importInProject(root, () => Promise.reject(new Error("broken config")))).rejects.toThrow("broken");
  expect(projectRoot()).toBeNull();
});
