/**
 * `whippet console` (decision 0587) and `whippet down` / `whippet up` (decision 0585).
 */
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { main } from "../../src/cli";
import { HISTORY_FILE, runConsole } from "../../src/cli/console";
import { hashSecret, MAINTENANCE_FILE, maintenanceStorage, readMaintenance } from "../../src/maintenance/state";
import { createStorage } from "../../src/storage/storage";
import { memoryDriver } from "../../src/storage/memory";
import { configureLogging } from "../../src/log/index";

const scratch = mkdtempSync(join(import.meta.dir, ".tmp-console-"));
const nodeEnv = Bun.env.NODE_ENV;
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});
afterEach(() => {
  if (nodeEnv === undefined) delete Bun.env.NODE_ENV;
  else Bun.env.NODE_ENV = nodeEnv;
  configureLogging(null);
});

function io(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: { cwd, stdout: (text: string) => void out.push(text), stderr: (text: string) => void err.push(text) },
  };
}

const CONFIG =
  'import { defineConfig } from "whippet-lang/config";\n\nexport default defineConfig({ secret: "console-test-secret-".padEnd(40, "x") });\n';

function project(name: string, files: Record<string, string> = {}): string {
  const root = join(scratch, name);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "whippet.config.ts"), CONFIG);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

describe("whippet console", () => {
  test("loads config, storage, models and jobs, evaluates lines and keeps history", async () => {
    const root = project("console", {
      "app/models/blog-post.ts":
        'import { t } from "elysia";\nimport { defineModel } from "whippet-lang/data";\n\nexport const posts = defineModel("posts", { columns: { id: t.Integer() } });\nexport const other = 1;\n',
      "app/jobs/ping.ts":
        'import { defineJob } from "whippet-lang/jobs";\n\nexport default defineJob({ name: "console-ping", run: () => undefined });\n',
      "app/db.ts": "export default { close: () => { (globalThis as Record<string, unknown>).closed = true; } };\n",
    });
    const input = new PassThrough();
    const output = new PassThrough();
    let printed = "";
    output.on("data", (chunk) => (printed += String(chunk)));
    const run = io(root);
    const done = runConsole(["--env", "staging"], run.io, { input, output });
    // The REPL starts after the app loaded; lines are buffered until then.
    input.write("Object.keys(models).join(',') + ':' + posts.name\n");
    input.write("jobs.ping.name\n");
    input.write("await storage.set('k', 41), (await storage.get('k')) + 1\n");
    input.write("process.env.NODE_ENV\n");
    setTimeout(() => input.end(".exit\n"), 300);
    expect(await done).toBe(0);
    expect(run.out[0]).toContain("whippet console: staging. In scope:");
    expect(run.out[0]).toContain("enqueue");
    expect(printed).toContain("'posts:posts'");
    expect(printed).toContain("'console-ping'");
    expect(printed).toContain("42");
    expect(printed).toContain("'staging'");
    expect(Reflect.get(globalThis, "closed")).toBe(true);
    expect(existsSync(join(root, HISTORY_FILE))).toBe(true);
  });

  test("refuses production without --force, and bad options", async () => {
    const root = project("refuse");
    const refused = io(root);
    expect(await runConsole(["--env", "production"], refused.io)).toBe(2);
    expect(refused.err.join("")).toContain("Pass --force");
    expect(await runConsole(["--env", "Bad Env"], io(root).io)).toBe(2);
    expect(await runConsole(["--nope"], io(root).io)).toBe(2);
    const forced = io(root);
    const input = new PassThrough();
    const output = new PassThrough();
    output.resume();
    const done = runConsole(["--env", "production", "--force"], forced.io, { input, output });
    setTimeout(() => input.end(".exit\n"), 200);
    expect(await done).toBe(0);
  });

  test("reports an app that does not load", async () => {
    const root = project("broken", { "app/models/bad.ts": "throw new Error('model file broke');\n" });
    const run = io(root);
    expect(await main(["console", "--root", root], run.io)).toBe(1);
    expect(run.err.join("")).toContain("model file broke");
  });
});

describe("whippet down and up", () => {
  test("stores the state where every process reads it, and removes it", async () => {
    const root = project("down");
    const down = io(root);
    expect(
      await main(
        ["down", "--secret", "deploy-2026-12", "--retry", "5m", "--message", "Back soon", "--root", root],
        down.io,
      ),
    ).toBe(0);
    expect(down.out.join("\n")).toContain("open /deploy-2026-12 once");
    const store = maintenanceStorage(createStorage({ "": memoryDriver() }), root);
    expect(await readMaintenance(store)).toMatchObject({
      retry: 300,
      secret: hashSecret("deploy-2026-12"),
      message: "Back soon",
    });
    expect(readFileSync(join(root, "whippet.config.ts"), "utf8")).toBe(CONFIG);
    const again = io(root);
    expect(await main(["down", "--retry", "60", "--root", root], again.io)).toBe(0);
    expect(again.out[0]).toContain("stays down");
    const up = io(root);
    expect(await main(["up", "--root", root], up.io)).toBe(0);
    expect(up.out).toEqual(["whippet up: the app is live again."]);
    expect(await readMaintenance(store)).toBeNull();
    const twice = io(root);
    expect(await main(["up", "--root", root], twice.io)).toBe(0);
    expect(twice.out).toEqual(["whippet up: the app was not down."]);
  });

  test("usage errors", async () => {
    const root = project("usage");
    const cases: string[][] = [
      ["down", "--secret", "short"],
      ["down", "--secret"],
      ["down", "--retry", "soon"],
      ["down", "--message"],
      ["up", "--retry", "5"],
      ["down", "--what"],
    ];
    for (const args of cases) {
      const run = io(root);
      expect([args.join(" "), await main([...args, "--root", root], run.io)]).toEqual([args.join(" "), 2]);
      expect(run.err.join("")).toContain("Usage: whippet down");
    }
  });

  test("a storage failure is reported", async () => {
    const root = project("failing");
    // A folder where the file should be: writing the state fails.
    mkdirSync(join(root, MAINTENANCE_FILE), { recursive: true });
    const run = io(root);
    expect(await main(["down", "--root", root], run.io)).toBe(1);
    expect(run.err.join("")).toContain("whippet down:");
  });
});
