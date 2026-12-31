/**
 * Scheduled tasks across processes (decision 0704): two schedulers sharing one SQLite storage run each scheduled
 * time once, and a run still going in one keeps the other from starting the next.
 */
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireLock } from "../../src/storage/lock";
import { fsDriver } from "../../src/storage/fs";
import { configureStorage } from "../../src/storage/registry";
import { sqliteDriver } from "../../src/storage/sqlite";
import { createStorage, type RootStorage } from "../../src/storage/storage";
import { planSchedule, startScheduler } from "../../src/tasks/scheduler";
import { runsSchedule } from "../../src/engine";
import { memoryDriver } from "../../src/storage/memory";

const temp = mkdtempSync(join(tmpdir(), "whippet-scheduled-"));
afterAll(() => {
  configureStorage(null);
  rmSync(temp, { recursive: true, force: true });
});

const lockIn = (store: RootStorage) => (name: string, ttl: number) => acquireLock(name, { ttl, storage: store });

test("two processes run a scheduled time once", async () => {
  const file = join(temp, "shared.sqlite");
  const one = createStorage({ "": sqliteDriver({ path: file }) });
  const two = createStorage({ "": sqliteDriver({ path: file }) });
  const runs: string[] = [];
  const minute = new Date(2026, 0, 1, 10, 0, 0).getTime();
  const started = Date.now();
  // Both clocks reach the minute within about 20 ms; the second is 3 ms late.
  const scheduler = (store: RootStorage, who: string, late: number) =>
    startScheduler(planSchedule({ "* * * * *": ["cleanup"] }, ["cleanup"]), {
      now: () => new Date(minute - 20 + (Date.now() - started - late)),
      lock: lockIn(store),
      run: (_name, options) => {
        runs.push(`${who} ${options.scheduledTime?.toISOString() ?? ""}`);
        return Promise.resolve(null);
      },
    });
  const a = scheduler(one, "a", 0);
  const b = scheduler(two, "b", 3);
  await Bun.sleep(100);
  await a.stop();
  await b.stop();
  expect(runs).toHaveLength(1);
  expect(runs[0]).toEndWith(new Date(minute).toISOString());
  await one.close();
  await two.close();
});

test("a run still going in another process skips the next one there", async () => {
  const store = createStorage({ "": sqliteDriver({ path: join(temp, "running.sqlite") }) });
  const held = await acquireLock("tasks:cleanup:running", { storage: store });
  const logs: string[] = [];
  const runs: string[] = [];
  const minute = new Date(2026, 0, 1, 12, 0, 0).getTime();
  const scheduler = startScheduler(planSchedule({ "* * * * *": ["cleanup"] }, ["cleanup"]), {
    now: () => new Date(minute - 10),
    lock: lockIn(store),
    log: (text) => logs.push(text),
    run: (name) => {
      runs.push(name);
      return Promise.resolve(null);
    },
  });
  await Bun.sleep(60);
  await scheduler.stop();
  expect(runs).toEqual([]);
  expect(logs[0]).toContain("task cleanup is still running in another process; skipped the run of");
  await held?.release();
  await store.close();
});

test("a storage that cannot lock runs the schedule without locks", async () => {
  configureStorage(createStorage({ "": fsDriver({ base: join(temp, "files") }) }));
  const runs: string[] = [];
  const minute = new Date(2026, 0, 1, 13, 0, 0).getTime();
  const scheduler = startScheduler(planSchedule({ "* * * * *": ["cleanup"] }, ["cleanup"]), {
    now: () => new Date(minute - 10),
    run: (name) => {
      runs.push(name);
      return Promise.resolve(null);
    },
  });
  await Bun.sleep(60);
  await scheduler.stop();
  expect(runs).toEqual(["cleanup"]);
  configureStorage(null);
});

test("stopping while the locks are taken leaves the run alone", async () => {
  const runs: string[] = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const store = createStorage({ "": sqliteDriver({ path: ":memory:" }) });
  const minute = new Date(2026, 0, 1, 14, 0, 0).getTime();
  const scheduler = startScheduler(planSchedule({ "* * * * *": ["cleanup"] }, ["cleanup"]), {
    now: () => new Date(minute - 10),
    lock: async (name, ttl) => {
      await gate;
      return acquireLock(name, { ttl, storage: store });
    },
    run: (name) => {
      runs.push(name);
      return Promise.resolve(null);
    },
  });
  await Bun.sleep(40);
  const stopping = scheduler.stop();
  release();
  await stopping;
  await Bun.sleep(20);
  expect(runs).toEqual([]);
  // The run's lock was given back.
  const again = await acquireLock(`tasks:cleanup:run:${new Date(minute).toISOString()}`, { storage: store });
  expect(again).not.toBeNull();
  // Released before the storage closes: a lock left renewing would outlive this file in the shared test process.
  await again?.release();
  await store.close();
});

test("with private locks only the first worker runs the schedule", () => {
  const memory = createStorage({ "": memoryDriver() });
  const files = createStorage({ "": sqliteDriver({ path: join(temp, "workers.sqlite") }) });
  expect(runsSchedule(memory, {})).toBe(true);
  expect(runsSchedule(memory, { WHIPPET_WORKER_ID: "0" })).toBe(true);
  expect(runsSchedule(memory, { WHIPPET_WORKER_ID: "1" })).toBe(false);
  expect(runsSchedule(files, { WHIPPET_WORKER_ID: "1" })).toBe(true);
  void files.close();
});
