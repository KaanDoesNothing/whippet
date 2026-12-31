/**
 * Runtime config (decisions 0415 and 0416), cron expressions and the scheduler (0418), and `whippet task`
 * (0417).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { main } from "../../src/cli";
import { publicConfig } from "../../src/client/config";
import {
  configureRuntimeConfig,
  envName,
  publicConfigTag,
  resolveRuntimeConfig,
  runtimeConfig,
} from "../../src/runtime-config";
import { nextRun, parseCron } from "../../src/tasks/cron";
import { planSchedule, startScheduler } from "../../src/tasks/scheduler";
import { configureTasks, defineTask, isTaskRunning, scanTasks, taskFiles, taskNames } from "../../src/tasks/task";

const FIXTURES = join(import.meta.dir, "fixtures");

describe("runtime config", () => {
  test("env names: camelCase to UPPER_SNAKE, levels joined", () => {
    expect(envName(["public", "apiBase"])).toBe("WHIPPET_PUBLIC_API_BASE");
    expect(envName(["db", "maxPoolSize"])).toBe("WHIPPET_DB_MAX_POOL_SIZE");
    expect(envName(["oauth2Key"])).toBe("WHIPPET_OAUTH2_KEY");
  });

  test("environment values override defaults, converted to the default's type", () => {
    const config = resolveRuntimeConfig(
      { name: "a", port: 1, debug: false, hosts: ["x"], db: { url: "", pool: 2 }, public: { apiBase: "/api" } },
      {
        WHIPPET_NAME: "b",
        WHIPPET_PORT: "8080",
        WHIPPET_DEBUG: "1",
        WHIPPET_HOSTS: '["y","z"]',
        WHIPPET_DB_URL: "postgres://x",
        WHIPPET_PUBLIC_API_BASE: "https://api.example",
        WHIPPET_UNKNOWN: "ignored",
      },
    );
    // The test reads keys the fixture app never declared on RuntimeConfig.
    expect(config as unknown).toEqual({
      name: "b",
      port: 8080,
      debug: true,
      hosts: ["y", "z"],
      db: { url: "postgres://x", pool: 2 },
      public: { apiBase: "https://api.example" },
    });
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(Reflect.get(config, "db"))).toBe(true);
    expect(resolveRuntimeConfig({ debug: true }, { WHIPPET_DEBUG: "false" })).toMatchObject({ debug: false });
    expect(resolveRuntimeConfig({ db: { a: 1 } }, { WHIPPET_DB: '{"a":2}' })).toMatchObject({ db: { a: 2 } });
    expect(resolveRuntimeConfig(undefined, {})).toEqual({ public: {} });
  });

  test("clear errors at startup", () => {
    const bad =
      (option: unknown, env: Record<string, string> = {}) =>
      () =>
        resolveRuntimeConfig(option, env);
    expect(bad({ port: 1 }, { WHIPPET_PORT: "x" })).toThrow('runtimeConfig.port: WHIPPET_PORT="x" is not a number');
    expect(bad({ on: true }, { WHIPPET_ON: "yes" })).toThrow("is not a boolean");
    expect(bad({ list: [] }, { WHIPPET_LIST: "[" })).toThrow("WHIPPET_LIST is not valid JSON");
    expect(bad({ list: [] }, { WHIPPET_LIST: "[1, null]" })).not.toThrow();
    expect(bad({ secret: "" })).toThrow("maps to WHIPPET_SECRET, which Whippet reads itself");
    expect(bad({ fn: () => 1 })).toThrow("runtimeConfig.fn: is function");
    expect(bad({ when: new Date() })).toThrow("JSON values only");
    expect(bad({ n: Infinity })).toThrow("finite number");
    expect(bad({ public: 1 })).toThrow("runtimeConfig.public: must be an object");
    expect(bad("x")).toThrow("whippet: runtimeConfig: must be an object");
    expect(bad({ list: [] }, { WHIPPET_LIST: "[{}, 1n]" })).toThrow("not valid JSON");
  });

  test("runtimeConfig() outside a request, and the public tag", () => {
    configureRuntimeConfig(null);
    expect(runtimeConfig()).toEqual({ public: {} });
    expect(publicConfigTag({})).toBe("");
    expect(publicConfigTag({ a: "<b>&" })).toBe(
      '<script type="application/json" id="whippet-config">{"a":"\\u003cb\\u003e\\u0026"}</script>',
    );
    // On the server there is no page to read: the public config is empty there.
    expect(publicConfig()).toEqual({});
  });
});

describe("cron", () => {
  const at = (text: string) => new Date(text);
  const next = (expression: string, from: string) => nextRun(parseCron(expression), at(from));

  test("fields, ranges, lists, steps and names", () => {
    expect(next("0 * * * *", "2026-03-01T10:30:00")).toEqual(at("2026-03-01T11:00:00"));
    expect(next("*/15 9-17 * * mon-fri", "2026-03-06T17:50:00")).toEqual(at("2026-03-09T09:00:00"));
    expect(next("5,35 * * * *", "2026-03-01T10:05:00")).toEqual(at("2026-03-01T10:35:00"));
    expect(next("10/20 * * * *", "2026-03-01T10:31:00")).toEqual(at("2026-03-01T10:50:00"));
    expect(next("0 0 1 jan *", "2026-03-01T00:00:00")).toEqual(at("2027-01-01T00:00:00"));
    expect(next("0 12 * * 7", "2026-03-02T00:00:00")).toEqual(at("2026-03-08T12:00:00"));
    expect(next("0 0 29 2 *", "2026-03-01T00:00:00")).toEqual(at("2028-02-29T00:00:00"));
  });

  test("macros, and day of month OR day of week when both are set", () => {
    expect(next("@daily", "2026-03-01T10:00:00")).toEqual(at("2026-03-02T00:00:00"));
    expect(next("@hourly", "2026-03-01T10:00:00")).toEqual(at("2026-03-01T11:00:00"));
    expect(next("@weekly", "2026-03-02T10:00:00")).toEqual(at("2026-03-08T00:00:00"));
    expect(next("@monthly", "2026-03-02T10:00:00")).toEqual(at("2026-04-01T00:00:00"));
    expect(next("@yearly", "2026-03-02T10:00:00")).toEqual(at("2027-01-01T00:00:00"));
    // The 13th or any Friday: 2026-03-06 is a Friday.
    expect(next("0 0 13 * fri", "2026-03-01T00:00:00")).toEqual(at("2026-03-06T00:00:00"));
  });

  test("errors name the field", () => {
    expect(() => parseCron("* * *")).toThrow("needs five fields");
    expect(() => parseCron("60 * * * *")).toThrow("minute 60 is out of range");
    expect(() => parseCron("* 1-x * * *")).toThrow('"x" is not a valid hour');
    expect(() => parseCron("* 5-1 * * *")).toThrow("runs backwards");
    expect(() => parseCron("*/0 * * * *")).toThrow("positive whole number");
    expect(() => parseCron("1/2/3 * * * *")).toThrow("is not a valid minute");
    expect(() => parseCron("0 0 30 2 *")).toThrow("never matches a real date");
  });
});

describe("scheduler", () => {
  afterAll(() => {
    configureTasks(new Map());
  });

  test("plans check names and expressions", () => {
    expect(planSchedule(undefined, [])).toEqual([]);
    expect(planSchedule({ "@daily": "a" }, ["a"])[0]?.tasks).toEqual(["a"]);
    expect(() => planSchedule([], [])).toThrow("must be an object");
    expect(() => planSchedule({ "@daily": ["db:x"] }, [])).toThrow("Add app/tasks/db/x.ts");
    expect(() => planSchedule({ "@daily": [1] }, [])).toThrow("Add app/tasks/<name>.ts");
  });

  test("fires at the next time, skips a task still running, and stops", async () => {
    configureTasks(scanTasks(join(FIXTURES, "app", "tasks")));
    const runs: string[] = [];
    const logs: string[] = [];
    const errors: unknown[] = [];
    // The clock is just before a minute boundary, so the first run is due in 30 ms.
    const minute = new Date(2026, 0, 1, 10, 0, 0);
    let clock = minute.getTime() - 30;
    const scheduler = startScheduler(planSchedule({ "* * * * *": ["cleanup", "slow"] }), {
      now: () => new Date(clock),
      log: (text) => logs.push(text),
      error: (error) => errors.push(error),
      run: (name) => {
        runs.push(name);
        return name === "cleanup" ? Promise.reject(new Error("nope")) : Promise.resolve(null);
      },
    });
    await Bun.sleep(80);
    clock = minute.getTime() + 59_990;
    expect(runs).toEqual(["cleanup", "slow"]);
    await Bun.sleep(5);
    expect(errors).toHaveLength(1);
    await scheduler.stop();
    expect(logs).toEqual([]);
  });

  test("long waits re-arm the timer until the time comes", async () => {
    configureTasks(scanTasks(join(FIXTURES, "app", "tasks")));
    const runs: string[] = [];
    // Another minute than the test above: each scheduled run is locked once per storage (decision 0704).
    const minute = new Date(2026, 0, 1, 11, 0, 0).getTime();
    const started = Date.now();
    const scheduler = startScheduler(planSchedule({ "* * * * *": ["cleanup"] }), {
      now: () => new Date(minute - 40 + (Date.now() - started)),
      maxDelay: 10,
      run: (name) => {
        runs.push(name);
        return Promise.resolve(null);
      },
    });
    await Bun.sleep(25);
    expect(runs).toEqual([]);
    await Bun.sleep(60);
    expect(runs).toEqual(["cleanup"]);
    await scheduler.stop();
  });

  test("a task still running is skipped and logged", async () => {
    configureTasks(scanTasks(join(FIXTURES, "app", "tasks")));
    const { default: slow, releaseSlow } = await import("./fixtures/app/tasks/slow");
    expect(slow.run).toBeFunction();
    const logs: string[] = [];
    const { runTask } = await import("../../src/tasks/task");
    const running = runTask("slow");
    expect(isTaskRunning("slow")).toBe(true);
    const minute = new Date(2026, 0, 1, 10, 0, 0);
    const scheduler = startScheduler(planSchedule({ "* * * * *": ["slow"] }), {
      now: () => new Date(minute.getTime() - 10),
      log: (text) => logs.push(text),
    });
    await Bun.sleep(40);
    expect(logs[0]).toContain("task slow is still running; skipped");
    releaseSlow();
    await running;
    await scheduler.stop();
  });
});

describe("tasks", () => {
  test("names come from paths; _files and tests are not tasks", () => {
    const table = scanTasks(join(FIXTURES, "app", "tasks"));
    expect([...table.keys()]).toEqual(["broken", "cleanup", "db:migrate", "slow"]);
    expect(taskFiles(FIXTURES)).toContain("app/tasks/db/migrate.ts");
    expect(scanTasks(join(FIXTURES, "missing")).size).toBe(0);
    expect(() => defineTask({ run: 1 } as never)).toThrow("`run` must be a function");
  });

  test("whippet task list and run", async () => {
    const out: string[] = [];
    const err: string[] = [];
    const io = { cwd: FIXTURES, stdout: (text: string) => out.push(text), stderr: (text: string) => err.push(text) };
    expect(await main(["task", "list"], io)).toBe(0);
    expect(out[0]).toBe("broken\ncleanup\ndb:migrate\nslow");
    expect(await main(["task", "run", "cleanup", "--payload", '{"days":7}'], io)).toBe(0);
    expect(out.join("\n")).toContain('"days": 7');
    expect(out.at(-1)).toMatch(/^whippet task: cleanup finished in \d+ ms\.$/);
    expect(await main(["task", "run", "broken"], io)).toBe(1);
    expect(err.at(-1)).toContain("must export default defineTask");
    expect(await main(["task", "run"], io)).toBe(2);
    expect(await main(["task", "nope"], io)).toBe(2);
    expect(await main(["task", "run", "x", "--payload", "{"], io)).toBe(2);
    expect(await main(["task", "list", "--port", "1"], io)).toBe(2);
    expect(taskNames()).toContain("cleanup");
  });
});
