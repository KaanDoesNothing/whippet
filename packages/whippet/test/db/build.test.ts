/**
 * Migrations in the output of `whippet build` (decision 0483): copied as they are, and found by the built app
 * whatever its working directory.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runBuild } from "../../src/cli/build";
import { defineDatabase } from "../../src/db/index";
import { FAKE_FRAMEWORK, removeProject, tempProject } from "../cli/helpers";

const DB = JSON.stringify(pathToFileURL(join(import.meta.dir, "../../src/db/index.ts")).href);
const MIGRATIONS = {
  "app/db/migrations/0001-notes.sql": "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL);\n",
  "app/db/migrations/0002-seed.ts":
    "export function up(db) {\n  db.run(\"INSERT INTO notes (text) VALUES ('seeded')\");\n}\n",
};
const roots: string[] = [];
afterAll(() => {
  for (const root of roots) removeProject(root);
});

describe("migrations in a build", () => {
  test("are copied to dist/ and the built app migrates from the copy", async () => {
    const root = tempProject({
      ...MIGRATIONS,
      "app/pages/index.whip": "p Home",
      "app/server.ts": `import { defineDatabase } from ${DB};
const db = defineDatabase({ path: ":memory:", migrate: "always" });
export default (app) => app.get("/notes", () => ({ dir: db.paths.migrations, notes: db.all("SELECT text FROM notes") }));
`,
    });
    roots.push(root);
    const code = await runBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error: () => undefined });
    expect(code).toBe(0);
    const dist = join(root, "dist");
    for (const [path, content] of Object.entries(MIGRATIONS)) {
      expect(readFileSync(join(dist, path), "utf8")).toBe(content);
    }

    // Started from elsewhere, so the project's own folder is not where the migrations are found.
    const elsewhere = mkdtempSync(join(tmpdir(), "whippet-cwd-"));
    roots.push(elsewhere);
    const proc = Bun.spawn([process.execPath, join(dist, "server.js")], {
      cwd: elsewhere,
      env: { ...Bun.env, PORT: "0", HOST: "127.0.0.1", NODE_ENV: "", WHIPPET_BUILT_ROOT: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    try {
      const reader = proc.stdout.pipeThrough(new TextDecoderStream()).getReader();
      let out = "";
      let url: string | undefined;
      while (url === undefined) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`exited:\n${out}\n${await new Response(proc.stderr).text()}`);
        out += value;
        url = /listening on (http:\/\/\S+)/.exec(out)?.[1];
      }
      const body = (await (await fetch(`${url}notes`)).json()) as { dir: string; notes: unknown };
      expect(body.notes).toEqual([{ text: "seeded" }]);
      expect(body.dir).toBe(join(dist, "app", "db", "migrations"));
    } finally {
      proc.kill();
      await proc.exited;
    }
  }, 60_000);

  test("a project without migrations builds without the folder", async () => {
    const root = tempProject({ "app/pages/index.whip": "p Home" });
    roots.push(root);
    expect(await runBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error: () => undefined })).toBe(0);
    expect(existsSync(join(root, "dist", "app", "db"))).toBe(false);
  }, 60_000);
});

describe("defineDatabase in a built app", () => {
  test("uses the copy under WHIPPET_BUILT_ROOT only when it exists and no root was given", () => {
    const built = tempProject(MIGRATIONS);
    roots.push(built);
    const before = Bun.env.WHIPPET_BUILT_ROOT;
    Bun.env.WHIPPET_BUILT_ROOT = built;
    try {
      expect(defineDatabase({ path: ":memory:" }).paths.migrations).toBe(join(built, "app", "db", "migrations"));
      expect(defineDatabase({ path: ":memory:", migrations: "db/other" }).paths.migrations).toBe(
        join(process.cwd(), "db", "other"),
      );
      expect(defineDatabase({ path: ":memory:", root: "/srv/app" }).paths.migrations).toBe(
        resolve("/srv/app", "app", "db", "migrations"),
      );
    } finally {
      if (before === undefined) delete Bun.env.WHIPPET_BUILT_ROOT;
      else Bun.env.WHIPPET_BUILT_ROOT = before;
    }
  });
});
