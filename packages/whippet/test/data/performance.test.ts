/**
 * Data performance (decisions 0750 to 0759): the N+1 check and `expectNoNPlusOne`, its dev log and DevTools
 * section, pool settings, and read-replica routing over fake drivers. Real Postgres runs are in
 * `replicas-postgres.test.ts`.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { appFrame, noteQuery, problemText, shapeOf, suggestFor } from "../../src/data/checks";
import { recentQueryProblems, registerDataSection, watchQueriesInDevelopment } from "../../src/data/devtools";
import type { Driver, RawRow } from "../../src/data/driver";
import { defaultMax, poolSettings, workerCount } from "../../src/data/pool";
import { isRead, LAG_CHECK_EVERY, LAG_SQL, replicatedDriver, unreachable } from "../../src/data/replicas";
import {
  checking,
  currentDataScope,
  enterDataScope,
  keepDataScope,
  runCollecting,
  type QueryProblem,
} from "../../src/data/scope";
import { defineData, defineModel, sql } from "../../src/data/index";
import { clearDevtoolsSections, devtoolsSection } from "../../src/devtools/sections";
import { configureLogging } from "../../src/log/index";
import { loggerFromOptions } from "../../src/log/config";
import type { LogRecord } from "../../src/log/logger";
import { expectNoNPlusOne, testData } from "../../src/test/index";
import { t } from "elysia";
import { join, resolve } from "node:path";
import { freshData, models, posts, profiles, users } from "./fixtures";

afterEach(() => {
  watchQueriesInDevelopment(false);
  configureLogging(null);
  clearDevtoolsSections();
});

async function seed() {
  const db = freshData();
  for (const name of ["Ada", "Bo", "Cy", "Di", "Ed", "Flo"]) {
    const user = await db.users.insert({ email: `${name.toLowerCase()}@example.com`, name, bio: null, teamId: null });
    await db.posts.insertMany([
      { userId: user.id, title: `${name} 1` },
      { userId: user.id, title: `${name} 2` },
    ]);
  }
  return db;
}

describe("shapes and advice", () => {
  test("values and lists of values leave the shape", () => {
    expect(shapeOf('SELECT * FROM "posts" WHERE "id" IN ($1, $2::uuid, $3) LIMIT $4')).toBe(
      'SELECT * FROM "posts" WHERE "id" IN (?…) LIMIT ?',
    );
    expect(shapeOf('SELECT *\n  FROM "posts" WHERE "id" IN (?, ?)')).toBe(
      shapeOf('SELECT * FROM "posts" WHERE "id" IN (?)'),
    );
  });

  test("a lookup by a foreign key suggests the hasMany; by the key, every belongsTo", () => {
    expect(suggestFor({ model: posts, models, columns: ["userId"] })).toEqual({
      relation: "users.posts",
      suggestion: 'db.users.with("posts")',
    });
    expect(suggestFor({ model: users, models, columns: ["id"] })).toEqual({
      relation: "posts.author",
      suggestion: 'db.posts.with("author") or db.profiles.with("user")',
    });
    expect(suggestFor({ model: profiles, models, columns: ["userId"] }).suggestion).toBe('db.users.with("profile")');
  });

  test("without a relation: one query with a list, keyed as the app named the model", () => {
    expect(suggestFor({ model: posts, models: { articles: posts }, columns: ["title"] })).toEqual({
      relation: null,
      suggestion: "db.articles.where({ title: [...values] })",
    });
    expect(suggestFor({ model: posts, models, columns: [] }).suggestion).toBe(
      "one query with an IN list of the values",
    );
  });

  test("the first frame outside Whippet, relative to the project", () => {
    const stack = [
      "Error",
      `    at rows (${resolve(import.meta.dir, "../../src/data/query.ts")}:10:5)`,
      "    at processTicksAndRejections (native:7:39)",
      "    at node:internal/foo:1:1",
      `    at async load (${join(process.cwd(), "app", "pages", "users.whip")}:14:22)`,
    ].join("\n");
    expect(appFrame(stack)).toBe("app/pages/users.whip:14:22");
    expect(appFrame("Error\n    at native")).toBeNull();
  });

  test("the warning names the statement, the request, the columns, the place and the call", () => {
    const problem: QueryProblem = {
      statement: 'SELECT * FROM "posts" WHERE "userId" = ?',
      summary: "SELECT posts",
      model: "posts",
      columns: ["userId"],
      relation: "users.posts",
      count: 6,
      suggestion: 'db.users.with("posts")',
      location: "app/pages/users.whip:3:9",
      request: "GET /users",
      at: 0,
    };
    expect(problemText(problem)).toBe(
      "N+1 queries: SELECT posts ran 6 times with different values in GET /users (posts.userId) at " +
        'app/pages/users.whip:3:9. Load them at once: db.users.with("posts")',
    );
    expect(problemText({ ...problem, request: null, location: null, model: null })).toBe(
      'N+1 queries: SELECT posts ran 6 times with different values. Load them at once: db.users.with("posts")',
    );
  });
});

describe("expectNoNPlusOne", () => {
  test("a query per row fails with the relation to load and this file as the place", async () => {
    const db = await seed();
    const error = await expectNoNPlusOne(async () => {
      for (const user of await db.users.all()) await db.posts.where({ userId: user.id }).all();
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message; // Checked to be an Error on the line above.
    expect(message).toContain("expectNoNPlusOne: 1 query pattern ran once per row:");
    expect(message).toContain('Load them at once: db.users.with("posts")');
    expect(message).toContain("(posts.userId)");
    expect(message).toContain("performance.test.ts:");
  });

  test("with(...) passes and returns what the function returned", async () => {
    const db = await seed();
    const counts = await expectNoNPlusOne(async () => {
      const people = await db.users.with("posts").all();
      return people.map((user) => user.posts.length);
    });
    expect(counts).toEqual([2, 2, 2, 2, 2, 2]);
  });

  test("find in a loop suggests the belongsTo relations; raw SQL and inserts get their own advice", async () => {
    const db = await seed();
    const found: string[] = [];
    for (const run of [
      async () => {
        for (const post of await db.posts.all()) await db.users.find(post.userId);
      },
      async () => {
        for (const id of [1, 2, 3, 4, 5]) await db.sql`SELECT * FROM "posts" WHERE "id" = ${id}`;
      },
      async () => {
        for (const title of ["a", "b", "c", "d", "e"]) await db.posts.insert({ userId: 1, title });
      },
      async () => {
        for (const id of [1, 2, 3, 4, 5]) await db.posts.where({ userId: id }).count();
      },
    ]) {
      const error = await expectNoNPlusOne(run).catch((caught: unknown) => caught);
      found.push(error instanceof Error ? error.message : "passed");
    }
    expect(found[0]).toContain('db.posts.with("author") or db.profiles.with("user")');
    expect(found[1]).toContain("one query with an IN list of the values, or with(...) on the query of the rows");
    expect(found[2]).toContain("INSERT posts ran 5 times");
    expect(found[2]).toContain("db.posts.insertMany([...])");
    expect(found[3]).toContain("SELECT posts ran 5 times");
  });

  test("fewer runs, the same values again, or queries without values are not N+1", async () => {
    const db = await seed();
    await expectNoNPlusOne(async () => {
      for (const id of [1, 2, 3, 4]) await db.posts.where({ userId: id }).all();
      for (let i = 0; i < 10; i++) await db.users.find(1);
      for (let i = 0; i < 10; i++) await db.sql`SELECT 1 AS one`;
    });
    await expect(
      expectNoNPlusOne(
        async () => {
          for (const id of [1, 2, 3]) await db.posts.where({ userId: id }).all();
        },
        { threshold: 3 },
      ),
    ).rejects.toThrow("SELECT posts ran 3 times");
    expect(() => expectNoNPlusOne(() => 1, { threshold: 1 })).toThrow("threshold is a whole number of 2 or more");
  });

  test("the count keeps growing after the report, and checks end with the function", async () => {
    const db = await seed();
    const seen: QueryProblem[] = [];
    await runCollecting({ threshold: 2, report: (problem) => seen.push(problem) }, async () => {
      for (const id of [1, 2, 3, 4]) await db.posts.where({ userId: id }).all();
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.count).toBe(4);
    expect(checking()).toBe(false);
    expect(currentDataScope()).toBeUndefined();
    noteQuery("SELECT 1 WHERE 1 = ?", [1], null); // No scope: nothing happens.
  });

  test("values that are not JSON count by their text", async () => {
    const seen: QueryProblem[] = [];
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    await runCollecting({ threshold: 2, report: (problem) => seen.push(problem) }, () => {
      noteQuery("SELECT * FROM t WHERE a = ?", [loop, 1n], null);
      noteQuery("SELECT * FROM t WHERE a = ?", [loop, 2n], null);
      noteQuery("UPDATE t SET a = ?", [1], null);
      noteQuery("UPDATE t SET a = ?", [2], null);
    });
    expect(seen.map((problem) => problem.summary)).toEqual(["SELECT t"]);
  });

  test("testData works inside it", async () => {
    const note = defineModel("notes", { columns: { id: t.Integer(), body: t.String() } });
    const db = testData({ note });
    await expectNoNPlusOne(() => db.note.insertMany([{ body: "a" }, { body: "b" }]));
    expect(await db.note.count()).toBe(2);
  });
});

describe("request scopes", () => {
  test("nothing is entered while nothing needs a scope", async () => {
    await (async () => {
      await Promise.resolve();
      enterDataScope(new Request("http://localhost/"));
      expect(currentDataScope()).toBeUndefined();
    })();
  });

  test("a request inside expectNoNPlusOne reports with its method and path", async () => {
    const db = await seed();
    const error = await expectNoNPlusOne(async () => {
      // As the plugin's onRequest hook does for `app.handle(...)` inside the test.
      await keepDataScope(async () => {
        enterDataScope(new Request("http://localhost/users?page=2"));
        for (const id of [1, 2, 3, 4, 5]) await db.posts.where({ userId: id }).all();
      });
    }).catch((caught: unknown) => caught);
    expect(error instanceof Error ? error.message : "").toContain("in GET /users (posts.userId)");
  });

  test("keepDataScope puts the caller's scope back", async () => {
    await runCollecting({ threshold: 5, report: () => undefined }, async () => {
      const outer = currentDataScope();
      await keepDataScope(async () => {
        enterDataScope(new Request("http://localhost/inner"));
        expect(currentDataScope()?.request).toBe("GET /inner");
        await Promise.resolve();
      });
      expect(currentDataScope()).toBe(outer);
      await keepDataScope(async () => {
        await Promise.resolve();
        enterDataScope(new Request("http://localhost/later"));
        await Promise.resolve();
        expect(currentDataScope()?.request).toBe("GET /later");
      });
      expect(currentDataScope()).toBe(outer);
    });
  });
});

describe("development warnings and the DevTools Data tab", () => {
  test("each pattern is one warning and one row; the tab can be cleared", async () => {
    const records: LogRecord[] = [];
    configureLogging(
      loggerFromOptions(
        { channels: { memory: { driver: "custom", write: (record) => void records.push(record) } } },
        { production: false, root: process.cwd() },
      ),
    );
    watchQueriesInDevelopment(true);
    registerDataSection();
    expect(checking()).toBe(true);
    const db = await seed();
    await keepDataScope(async () => {
      enterDataScope(new Request("http://localhost/team"));
      for (const id of [1, 2, 3, 4, 5, 6]) await db.posts.where({ userId: id }).all();
    });
    const warnings = records.filter((record) => record.level === "warn");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.message).toContain("N+1 queries: SELECT posts ran 5 times with different values in GET /team");
    expect(warnings[0]?.fields).toMatchObject({ suggestion: 'db.users.with("posts")' });
    const section = devtoolsSection("data");
    const data = section?.data() as { threshold: number; problems: QueryProblem[] }; // The shape registerDataSection gives.
    expect(data.threshold).toBe(5);
    expect(data.problems.map((problem) => problem.count)).toEqual([6]);
    expect(await section?.act?.({ action: "clear" })).toEqual({ ok: true });
    expect(recentQueryProblems()).toEqual([]);
    await expect(section?.act?.({ action: "other" })).rejects.toThrow('Send { section: "data", action: "clear" }.');
  });

  test("the tab keeps the last 50 problems, newest first", async () => {
    watchQueriesInDevelopment(true);
    const db = await seed();
    for (let round = 0; round < 52; round++) {
      await keepDataScope(async () => {
        enterDataScope(new Request(`http://localhost/round/${String(round)}`));
        for (const id of [1, 2, 3, 4, 5]) await db.posts.where({ userId: id }).all();
      });
    }
    const problems = recentQueryProblems();
    expect(problems).toHaveLength(50);
    expect(problems[0]?.request).toBe("GET /round/51");
  });
});

describe("pool settings", () => {
  test("defaults per worker: 10, the budget of 80 shared out, never below 2", () => {
    expect(poolSettings(undefined, {})).toEqual({ max: 10, idleTimeout: 60, maxLifetime: 1800, connectionTimeout: 10 });
    expect(defaultMax(1)).toBe(10);
    expect(defaultMax(8)).toBe(10);
    expect(defaultMax(16)).toBe(5);
    expect(defaultMax(64)).toBe(2);
    expect(poolSettings(undefined, { WHIPPET_WORKERS: "16" }).max).toBe(5);
    expect(workerCount({ WHIPPET_WORKERS: "auto" })).toBeGreaterThan(0);
    expect(workerCount({ WHIPPET_WORKERS: "zero" })).toBe(1);
  });

  test("options in Whippet's words map to Bun.SQL's", () => {
    expect(poolSettings({ max: 4, idleTimeout: "5m", maxAge: false, timeout: 3 }, {})).toEqual({
      max: 4,
      idleTimeout: 300,
      maxLifetime: 0,
      connectionTimeout: 3,
    });
    expect(poolSettings({ idleTimeout: false, maxAge: "1h" }, {})).toMatchObject({ idleTimeout: 0, maxLifetime: 3600 });
  });

  test("bad values stop startup with the option's name", () => {
    expect(() => poolSettings({ max: 0 }, {})).toThrow("whippet: defineData.pool.max: 0 is not a connection count");
    expect(() => poolSettings({ max: 2.5 }, {})).toThrow("defineData.pool.max");
    // A plain JavaScript caller can pass any string.
    expect(() => poolSettings({ idleTimeout: "soon" as "1m" }, {})).toThrow("defineData.pool.idleTimeout");
  });
});

describe("defineData options for Postgres", () => {
  test("pool, replicas and replicaLag are Postgres only; replicas must be postgres URLs", () => {
    const database = { url: "sqlite://:memory:", models } as const;
    expect(() => defineData({ ...database, replicas: ["postgres://a/b"] })).toThrow(
      "whippet: defineData.replicas: applies to Postgres only",
    );
    expect(() => defineData({ ...database, pool: { max: 2 } })).toThrow("defineData.pool: applies to Postgres only");
    expect(() => defineData({ ...database, replicaLag: 2 })).toThrow("defineData.replicaLag: applies to Postgres only");
    expect(() =>
      defineData({ url: "postgres://u:secret@db/app", replicas: ["mysql://u:secret@db2/app"], models }),
    ).toThrow("whippet: defineData.replicas: mysql://u:***@db2/app is not a postgres:// URL");
    expect(() =>
      defineData({ url: "postgres://db/app", replicas: ["postgres://db2/app"], replicaLag: "x" as "1s", models }),
    ).toThrow("defineData.replicaLag");
  });

  test("db.primary is db itself without replicas, and itself on the primary", () => {
    const db = freshData();
    expect(db.primary).toBe(db);
    const pg = defineData({ url: "postgres://db/app", replicas: ["postgres://db2/app"], models });
    expect(pg.primary).not.toBe(pg);
    expect(pg.primary.primary).toBe(pg.primary);
    expect(() => defineData({ url: "sqlite://:memory:", models: { primary: users } })).toThrow(
      "a model cannot be called primary",
    );
  });
});

/** A fake driver that records what it ran and answers from `answer`. */
function fake(name: string, answer: (text: string) => RawRow[] | Error = () => [{ from: name }]) {
  const ran: string[] = [];
  const driver: Driver & { ran: string[]; closed: boolean } = {
    dialect: "postgres",
    ran,
    closed: false,
    all(text) {
      ran.push(text);
      const result = answer(text);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
    exec(text) {
      ran.push(text);
      return Promise.resolve();
    },
    transaction(fn) {
      ran.push("BEGIN");
      return fn(driver);
    },
    close() {
      driver.closed = true;
      return Promise.resolve();
    },
  };
  return driver;
}

const failure = (fields: Record<string, string>): Error => Object.assign(new Error("failed"), fields);
const READ = 'SELECT * FROM "users"';
const WRITE = 'UPDATE "users" SET "name" = $1 WHERE "id" = $2 RETURNING *';
const quiet = { threshold: 5, report: () => undefined };

describe("which statements are reads", () => {
  test.each([
    ['SELECT * FROM "users" WHERE "id" = $1', true],
    ["  -- note\n with recent AS (SELECT 1) SELECT * FROM recent", true],
    ["/* hi */ SELECT COUNT(*) FROM posts", true],
    ['SELECT "update", "lock" FROM "audit" WHERE note = \'for update; delete\'', true],
    ["SELECT * FROM users FOR UPDATE", false],
    ["SELECT * FROM users FOR NO KEY UPDATE", false],
    ["select * from jobs for share skip locked", false],
    ["SELECT * INTO backup FROM users", false],
    ["WITH gone AS (DELETE FROM users RETURNING *) SELECT * FROM gone", false],
    ["SELECT pg_advisory_lock(1)", false],
    ["SELECT pg_try_advisory_xact_lock(1)", false],
    ["SELECT nextval('users_id_seq')", false],
    ["SELECT set_config('app.user', '1', false)", false],
    ["SELECT 1; DELETE FROM users", false],
    ['INSERT INTO "users" DEFAULT VALUES RETURNING *', false],
    ["UPDATE users SET name = 'x'", false],
    ["SHOW search_path", false],
  ])("%p is a read: %p", (text, read) => {
    expect(isRead(text)).toBe(read);
  });

  test("connection errors and server shutdowns mean down; SQL errors do not", () => {
    expect(unreachable(failure({ code: "ERR_POSTGRES_CONNECTION_CLOSED" }))).toBe(true);
    expect(unreachable(failure({ code: "ECONNREFUSED" }))).toBe(true);
    expect(unreachable(failure({ code: "ERR_POSTGRES_SERVER_ERROR", errno: "57P01" }))).toBe(true);
    expect(unreachable(failure({ code: "ERR_POSTGRES_SYNTAX_ERROR", errno: "42601" }))).toBe(false);
    expect(unreachable("text")).toBe(false);
  });
});

describe("replica routing", () => {
  test("reads take turns on the replicas; writes, exec and transactions go to the primary", async () => {
    const primary = fake("primary");
    const one = fake("one");
    const two = fake("two");
    const driver = replicatedDriver(primary, [one, two], { maxLag: null, names: [] });
    expect(driver.dialect).toBe("postgres");
    expect(await driver.all(READ, [])).toEqual([{ from: "one" }]);
    expect(await driver.all(READ, [])).toEqual([{ from: "two" }]);
    expect(await driver.all(READ, [])).toEqual([{ from: "one" }]);
    expect(await driver.all(WRITE, ["x", 1])).toEqual([{ from: "primary" }]);
    await driver.exec("CREATE TABLE t (id int)");
    expect(await driver.transaction(async (tx) => tx.all(READ, []))).toEqual([{ from: "primary" }]);
    expect(primary.ran).toEqual([WRITE, "CREATE TABLE t (id int)", "BEGIN", READ]);
    await driver.close();
    expect([primary.closed, one.closed, two.closed]).toEqual([true, true, true]);
  });

  test("after a write in a request, that request reads from the primary; other requests do not", async () => {
    const primary = fake("primary");
    const replica = fake("replica");
    const driver = replicatedDriver(primary, [replica], { maxLag: null, names: [] });
    await runCollecting(quiet, async () => {
      expect(await driver.all(READ, [])).toEqual([{ from: "replica" }]);
      await driver.all(WRITE, ["x", 1]);
      expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    });
    await runCollecting(quiet, async () => {
      await driver.transaction(() => Promise.resolve(null));
      expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    });
    await runCollecting(quiet, async () => {
      await driver.exec("SELECT 1");
      expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    });
    await runCollecting(quiet, async () => {
      expect(await driver.all(READ, [])).toEqual([{ from: "replica" }]);
    });
  });

  test("an unreachable replica is skipped and checked again with growing waits until it answers", async () => {
    let clock = 0;
    let isDown = true;
    const records: LogRecord[] = [];
    configureLogging(
      loggerFromOptions(
        { channels: { memory: { driver: "custom", write: (record) => void records.push(record) } } },
        { production: false, root: process.cwd() },
      ),
    );
    const primary = fake("primary");
    const replica = fake("replica", () =>
      isDown ? failure({ code: "ERR_POSTGRES_CONNECTION_REFUSED" }) : [{ from: "replica", up: 1 }],
    );
    const driver = replicatedDriver(primary, [replica], {
      maxLag: null,
      names: ["replica 1 (db-2:5432)"],
      now: () => clock,
    });
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    expect(records[0]?.message).toBe(
      "whippet: data: replica 1 (db-2:5432) cannot be reached; its reads go to the other replicas or the primary until it answers.",
    );
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    expect(replica.ran).toEqual([READ]);
    clock = 1000; // The first check is due after 1 s; it fails, and the next waits 2 s.
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    await Bun.sleep(0);
    expect(replica.ran).toEqual([READ, "SELECT 1 AS up"]);
    clock = 2500;
    await driver.all(READ, []);
    expect(replica.ran).toHaveLength(2);
    isDown = false;
    clock = 3000;
    await driver.all(READ, []);
    await Bun.sleep(0);
    expect(records.at(-1)?.message).toBe("whippet: data: replica 1 (db-2:5432) answers again.");
    expect(await driver.all(READ, [])).toEqual([{ from: "replica", up: 1 }]);
    expect(records.filter((record) => record.level === "warn")).toHaveLength(1);
  });

  test("a read refused for being on a standby runs again on the primary; SQL errors are thrown", async () => {
    const primary = fake("primary");
    let error = failure({ errno: "25006" });
    const replica = fake("replica", () => error);
    const driver = replicatedDriver(primary, [replica], { maxLag: null, names: [] });
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    error = failure({ errno: "40001" });
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    error = failure({ code: "ERR_POSTGRES_SYNTAX_ERROR", errno: "42601" });
    await expect(driver.all(READ, [])).rejects.toThrow("failed");
    expect(replica.ran).toHaveLength(3);
  });

  test("with replicaLag, a replica further behind is skipped until it catches up", async () => {
    let clock = 0;
    let lag = 10;
    const primary = fake("primary");
    const replica = fake("replica", (text) => (text === LAG_SQL ? [{ lag: String(lag) }] : [{ from: "replica" }]));
    const driver = replicatedDriver(primary, [replica], { maxLag: 2, names: [], now: () => clock });
    // Unknown lag at first: the replica is used while its first check runs.
    expect(await driver.all(READ, [])).toEqual([{ from: "replica" }]);
    await Bun.sleep(0);
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    lag = 0;
    clock = LAG_CHECK_EVERY;
    await driver.all(READ, []);
    await Bun.sleep(0);
    expect(await driver.all(READ, [])).toEqual([{ from: "replica" }]);
    expect(replica.ran.filter((text) => text === LAG_SQL)).toHaveLength(2);
  });

  test("with every replica down, reads go to the primary", async () => {
    configureLogging(
      loggerFromOptions(
        { channels: { quiet: { driver: "custom", write: () => undefined } } },
        { production: false, root: "." },
      ),
    );
    const primary = fake("primary");
    const replica = fake("replica", () => failure({ code: "ECONNRESET" }));
    const driver = replicatedDriver(primary, [replica, replica], { maxLag: null, names: [] });
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
    expect(await driver.all(READ, [])).toEqual([{ from: "primary" }]);
  });
});

describe("raw SQL on a data object stays parameterized in the check", () => {
  test("sql`` with values is noted under its shape", async () => {
    const db = freshData();
    const seen: QueryProblem[] = [];
    await runCollecting({ threshold: 2, report: (problem) => seen.push(problem) }, async () => {
      await db.query(sql`SELECT * FROM "users" WHERE "id" = ${1}`);
      await db.query(sql`SELECT * FROM "users" WHERE "id" = ${2}`);
    });
    expect(seen[0]?.statement).toBe('SELECT * FROM "users" WHERE "id" = ?');
    expect(seen[0]?.model).toBeNull();
  });
});
