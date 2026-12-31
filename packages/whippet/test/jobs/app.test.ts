/**
 * Jobs in an app (decisions 0575 and 0579): the `jobs` option, importing `app/jobs`, `app/listeners` and
 * `app/notifications` at startup, workers that start and stop with the engine, `whippet jobs ...`, the build's
 * file list, and the DevTools Jobs section.
 */
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliIo } from "../../src/cli";
import { runJobsCommand } from "../../src/cli/jobs";
import { clearDevtoolsSections, devtoolsSection } from "../../src/devtools/sections";
import { createEngine } from "../../src/engine";
import { emit } from "../../src/events/listeners";
import { clearListeners, listenersOf } from "../../src/events/listeners";
import { jobFiles, setupJobs } from "../../src/jobs/config";
import { enqueue } from "../../src/jobs/enqueue";
import { registerJobsSection } from "../../src/jobs/devtools";
import { memoryBackend } from "../../src/jobs/memory";
import { jobsState } from "../../src/jobs/state";
import { runJobs } from "../../src/jobs/worker";
import { defineJob } from "../../src/jobs/define";

const src = join(import.meta.dir, "../../src").replaceAll("\\", "/");
const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  clearListeners();
  jobsState().backend = memoryBackend();
});

/** A project folder with a job, a listener file of two listeners, a notification and a config. */
function project(config: string | null): string {
  const root = mkdtempSync(join(tmpdir(), "whippet-jobs-app-"));
  dirs.push(root);
  for (const folder of ["app/jobs", "app/listeners", "app/notifications"])
    mkdirSync(join(root, folder), { recursive: true });
  const marker = `globalThis.__jobsApp ??= []`;
  writeFileSync(
    join(root, "app/jobs/hello.ts"),
    `import { defineJob } from "${src}/jobs/define";\n${marker};\nexport default defineJob({ name: "app:hello", run: (p) => { globalThis.__jobsApp.push(p); } });\n`,
  );
  writeFileSync(
    join(root, "app/events.ts"),
    `import { defineEvent } from "${src}/events/define";\nexport const signedUp = defineEvent("app.signed-up");\n`,
  );
  writeFileSync(
    join(root, "app/listeners/welcome.ts"),
    `import { defineListener } from "${src}/events/define";\nimport { signedUp } from "../events";\n${marker};\n` +
      `export default [defineListener(signedUp, (p) => { globalThis.__jobsApp.push(["inline", p]); }), ` +
      `defineListener(signedUp, (p) => { globalThis.__jobsApp.push(["queued", p]); }, { queued: true })];\n`,
  );
  writeFileSync(
    join(root, "app/notifications/note.ts"),
    `import { defineNotification } from "${src}/notifications/notify";\nexport default defineNotification({ name: "app:note", via: ["database"], queued: true });\n`,
  );
  writeFileSync(join(root, "app/jobs/_helper.ts"), "export const ignored = true;\n");
  if (config !== null) writeFileSync(join(root, "whippet.config.ts"), config);
  return root;
}

function seen(): unknown[] {
  const value: unknown = Reflect.get(globalThis, "__jobsApp");
  return Array.isArray(value) ? value : [];
}

function io(): CliIo & { out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { cwd: process.cwd(), out, err, stdout: (text) => out.push(text), stderr: (text) => err.push(text) };
}

const SECRET = `secret: "${"s".repeat(40)}"`;

describe("setupJobs", () => {
  test("refuses bad options and picks the backend", async () => {
    const root = mkdtempSync(join(tmpdir(), "whippet-jobs-setup-"));
    dirs.push(root);
    const context = { root, production: false };
    expect(() => setupJobs({ workers: -1 }, context)).toThrow("whippet: jobs.workers: must be a whole number");
    expect(() => setupJobs({ queues: ["a b"] }, context)).toThrow('queue "a b" must be letters');
    expect(() => setupJobs({ backend: "mongo" as "memory" }, context)).toThrow(
      'jobs.backend: "mongo" is not a backend',
    );
    expect(() => setupJobs({ pollInterval: 0 }, context)).toThrow("jobs.pollInterval");
    const production = setupJobs(true, { root, production: true });
    expect(production.backend.name).toBe("sqlite");
    await production.stop();
    const own = memoryBackend();
    const custom = setupJobs({ backend: own, workers: 0 }, context);
    expect(jobsState().backend).toBe(own);
    custom.start();
    expect(jobsState().stops.size).toBe(0);
    await custom.stop();
    expect(jobsState().backend).not.toBe(own);
    const sqlite = setupJobs({ backend: "sqlite", path: ":memory:" }, context);
    expect(sqlite.backend.name).toBe("sqlite");
    await sqlite.stop();
    // `false` runs no workers here; an app without jobs starts none either.
    const off = setupJobs(false, context);
    off.start();
    expect(jobsState().stops.size).toBe(0);
    await off.stop();
  });

  test("imports the app's folders at startup and runs jobs on its workers until stopped", async () => {
    const root = project(null);
    const jobs = setupJobs({ workers: 1, pollInterval: 1 }, { root, production: false });
    await jobsState().loading;
    expect(listenersOf("app.signed-up")).toEqual(["welcome.0", "welcome.1"]);
    expect(jobsState().jobs.has("notification:app:note")).toBe(true);
    jobs.start();
    jobs.start();
    const hello = jobsState().jobs.get("app:hello");
    if (hello === undefined) throw new Error("app:hello was not registered");
    await enqueue(hello, { n: 1 });
    await emit("app.signed-up", { id: 7 });
    for (let i = 0; i < 50 && seen().length < 3; i += 1) await Bun.sleep(10);
    await jobs.stop();
    expect(seen()).toContainEqual({ n: 1 });
    expect(seen()).toContainEqual(["inline", { id: 7 }]);
    expect(seen()).toContainEqual(["queued", { id: 7 }]);
    expect(jobFiles(root)).toEqual(["app/jobs/hello.ts", "app/listeners/welcome.ts", "app/notifications/note.ts"]);
  });

  test("a file that fails to import is logged, and the queue still works", async () => {
    const root = mkdtempSync(join(tmpdir(), "whippet-jobs-broken-"));
    dirs.push(root);
    mkdirSync(join(root, "app/listeners"), { recursive: true });
    writeFileSync(join(root, "app/listeners/bad.ts"), "export default 42;\n");
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      const jobs = setupJobs(undefined, { root, production: false });
      await jobsState().loading;
      await jobs.stop();
    } finally {
      console.error = original;
    }
    expect(String(errors[0])).toContain("loading app/jobs, app/listeners or app/notifications failed");
  });
});

describe("the engine", () => {
  test("starts workers with the server and stops them with it", async () => {
    const root = project(null);
    const engine = createEngine(
      { jobs: { workers: 1 }, notifications: { database: "memory" } },
      { root, buildId: () => "t" },
    );
    await jobsState().loading;
    engine.start();
    expect(jobsState().stops.size).toBe(1);
    await engine.stop();
    expect(jobsState().stops.size).toBe(0);
  });
});

describe("whippet jobs", () => {
  const config = `export default { ${SECRET}, jobs: { backend: "sqlite", path: "data/q.sqlite" } };\n`;

  test("refuses usage problems and a memory queue", async () => {
    const shell = io();
    expect(await runJobsCommand([], shell)).toBe(2);
    expect(await runJobsCommand(["retry"], shell)).toBe(2);
    expect(await runJobsCommand(["work", "--workers", "0"], shell)).toBe(2);
    expect(await runJobsCommand(["work", "--queue"], shell)).toBe(2);
    expect(await runJobsCommand(["list", "--nope"], shell)).toBe(2);
    expect(shell.err.every((line) => line.startsWith("whippet jobs: "))).toBe(true);
    const memory = project(`export default { ${SECRET} };\n`);
    expect(await runJobsCommand(["list", "--root", memory], shell)).toBe(1);
    expect(shell.err.at(-1)).toContain("the queue is in memory");
  });

  test("lists, retries and flushes failed jobs, and works until stopped", async () => {
    const root = project(config);
    const shell = io();
    // Queue two jobs that fail, through the same SQLite file the command opens.
    const setup = setupJobs({ backend: "sqlite", path: "data/q.sqlite", workers: 0 }, { root, production: false });
    const failing = defineJob({
      name: "app:failing",
      retries: 0,
      run: () => {
        throw new Error("nope");
      },
    });
    await enqueue(failing, {});
    await enqueue(failing, {});
    await runJobs();
    const [first] = await jobsState().backend.list("failed", 5);
    await setup.stop();

    expect(await runJobsCommand(["failed", "--root", root], shell)).toBe(0);
    expect(shell.out[0]).toBe("whippet jobs: 0 waiting, 0 running, 2 failed.");
    expect(shell.out.filter((line) => line.includes("app:failing") && line.endsWith("nope"))).toHaveLength(2);
    expect(await runJobsCommand(["retry", "missing", "--root", root], shell)).toBe(1);
    expect(await runJobsCommand(["retry", first?.id ?? "", "--root", root], shell)).toBe(0);
    expect(shell.out.at(-1)).toBe("whippet jobs: queued again 1 failed jobs.");
    expect(await runJobsCommand(["flush", "--all", "--root", root], shell)).toBe(0);
    expect(shell.out.at(-1)).toBe("whippet jobs: deleted 1 failed jobs.");
    expect(await runJobsCommand(["list", "--root", root], shell)).toBe(0);
    expect(shell.out.at(-2)).toBe("whippet jobs: 1 waiting, 0 running, 0 failed.");

    // `work` runs the waiting `app:failing` job (it fails again) and stops when told.
    let stop = (): void => undefined;
    const stopped = new Promise<void>((done) => {
      stop = done;
    });
    const working = runJobsCommand(
      ["work", "--workers", "1", "--queue", "default", "--root", root],
      shell,
      () => stopped,
    );
    for (let i = 0; i < 100; i += 1) {
      await Bun.sleep(10);
      if (shell.out.some((line) => line.includes("1 workers on the sqlite queue"))) break;
    }
    await Bun.sleep(50);
    stop();
    expect(await working).toBe(0);
    expect(shell.out.at(-1)).toBe("whippet jobs: finishing the jobs in progress.");
  });
});

describe("the DevTools Jobs section", () => {
  test("shows counts, jobs and events, and retries or deletes failed jobs", async () => {
    clearDevtoolsSections();
    registerJobsSection();
    const section = devtoolsSection("jobs");
    const failing = defineJob({
      name: "dev:failing",
      retries: 0,
      run: () => {
        throw new Error("x");
      },
    });
    await enqueue(failing, {});
    await runJobs();
    await enqueue(failing, {}, { delay: 60 });
    await emit("dev.event", null);
    const data = (await section?.data()) as Record<string, unknown>;
    expect(data).toMatchObject({ backend: "memory", counts: { waiting: 1, running: 0, failed: 1 } });
    expect((data.events as { name: string }[])[0]?.name).toBe("dev.event");
    expect(await section?.act?.({ action: "retry" })).toEqual({ count: 1 });
    expect(await section?.act?.({ action: "flush", id: "missing" })).toEqual({ count: 0 });
    await expect(section?.act?.({ action: "explode" })).rejects.toThrow('action: "retry" | "flush"');
    clearDevtoolsSections();
  });
});

describe("whippet jobs work without a stop function", () => {
  test("stops on SIGTERM after the jobs in progress", async () => {
    const root = project(`export default { ${SECRET}, jobs: { backend: "sqlite", path: "data/q.sqlite" } };\n`);
    const shell = io();
    const working = runJobsCommand(["work", "--root", root], shell);
    for (let i = 0; i < 100 && !shell.out.some((line) => line.includes("workers on")); i += 1) await Bun.sleep(10);
    process.emit("SIGTERM");
    expect(await working).toBe(0);
    expect(shell.out[0]).toBe("whippet jobs: 2 workers on the sqlite queue. Ctrl+C stops them.");
  });
});
