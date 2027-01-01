/**
 * Pools, read replicas and the N+1 check against a real Postgres (decisions 0752 to 0754). It runs only when
 * WHIPPET_TEST_POSTGRES_URL names a database the test may empty. The "replica" is a second URL for the same server
 * (another host spelling), so routing, read-your-writes, failover and span tags are tested; replication itself is not
 * (decision 0759).
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineData, type Data } from "../../src/data/index";
import { migrationText, snapshotOf } from "../../src/data/schema";
import { runCollecting } from "../../src/data/scope";
import { configureLogging } from "../../src/log/index";
import { loggerFromOptions } from "../../src/log/config";
import type { LogRecord } from "../../src/log/logger";
import { setPipeline, type FinishedSpan } from "../../src/telemetry/tracer";
import { expectNoNPlusOne } from "../../src/test/index";
import { models } from "./fixtures";

const url = Bun.env.WHIPPET_TEST_POSTGRES_URL ?? "";
const reason = "skipped: set WHIPPET_TEST_POSTGRES_URL to a Postgres database this test may empty";
const skip = url === "";

/** The same server under another host name, standing in for a replica. */
function otherSpelling(address: string): string {
  const parsed = new URL(address);
  parsed.hostname = parsed.hostname === "localhost" ? "127.0.0.1" : "localhost";
  return parsed.toString();
}

/** The URL with a port nothing listens on. */
function deadReplica(address: string): string {
  const parsed = new URL(address);
  parsed.port = "1";
  return parsed.toString();
}

let dir = "";
let ended: FinishedSpan[] = [];
const records: LogRecord[] = [];
const nodes = () =>
  ended
    .filter((span) => span.attributes["db.system.name"] === "postgresql")
    .map((span) => span.attributes["whippet.db.node"]);

beforeAll(() => {
  if (skip) return;
  dir = mkdtempSync(join(tmpdir(), "whippet-pg-replicas-"));
  const change = migrationText(
    { version: 1, dialect: "postgres", tables: {} },
    snapshotOf(Object.values(models), "postgres"),
  );
  writeFileSync(join(dir, "0001-create.sql"), change?.text ?? "");
  configureLogging(
    loggerFromOptions(
      { channels: { memory: { driver: "custom", write: (record) => void records.push(record) } } },
      { production: false, root: dir },
    ),
  );
});

afterEach(() => {
  setPipeline(null);
});

afterAll(() => {
  configureLogging(null);
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

const trace = (): void => {
  ended = [];
  setPipeline({ sampleRate: 1, onEnd: (span) => ended.push(span) });
};

async function seeded(db: Data<typeof models>): Promise<void> {
  await db.fresh();
  const team = await db.teams.insert({ name: "Core" });
  for (const name of ["Ada", "Bo", "Cy", "Di", "Ed"]) {
    const user = await db.users.insert({ email: `${name}@example.com`, name, bio: null, teamId: team.id });
    await db.posts.insert({ userId: user.id, title: `${name}'s post` });
  }
}

describe(skip ? `postgres replicas (${reason})` : "postgres replicas", () => {
  test.skipIf(skip)("reads go to the replica, writes and migrations to the primary; spans name the node", async () => {
    const db = defineData({ url, replicas: [otherSpelling(url)], replicaLag: "5s", migrations: dir, models });
    try {
      await seeded(db);
      trace();
      expect(await db.users.count()).toBe(5);
      await db.teams.insert({ name: "Docs" });
      expect(await db.teams.count()).toBe(2);
      await db.transaction(async (tx) => {
        await tx.teams.where({ name: "Docs" }).update({ name: "Guides" });
        expect(await tx.teams.where({ name: "Guides" }).count()).toBe(1);
      });
      expect(await db.primary.teams.count()).toBe(2);
      expect(await db.sql`SELECT pg_try_advisory_lock(${42}) AS taken`).toEqual([{ taken: true }]);
      // The first read also measures the replica's lag (replicaLag is set). That check starts without being waited
      // for, so its span may end at any point: count it apart (the only replica span without a table), and check
      // the order of the statements the test itself ran.
      const lagCheck = (span: (typeof ended)[number]) =>
        span.attributes["whippet.db.node"] === "replica 1" && span.attributes["db.collection.name"] === undefined;
      expect(ended.filter((span) => span.attributes["db.system.name"] === "postgresql" && lagCheck(span))).toHaveLength(
        1,
      );
      expect(
        ended
          .filter((span) => span.attributes["db.system.name"] === "postgresql" && !lagCheck(span))
          .map((span) => span.attributes["whippet.db.node"]),
      ).toEqual(["replica 1", "primary", "replica 1", "primary", "primary", "primary", "primary"]);
      const replicaSpan = ended.find((span) => span.attributes["whippet.db.node"] === "replica 1");
      expect(replicaSpan?.attributes["server.address"]).toBe(new URL(otherSpelling(url)).hostname);
      expect(typeof replicaSpan?.attributes["server.port"]).toBe("number");
      // Host and port only: never the URL with its user and password.
      expect(JSON.stringify(ended)).not.toContain("@");
      expect((await db.status()).map((row) => row.state)).toEqual(["applied"]);
    } finally {
      await db.close();
    }
  });

  test.skipIf(skip)(
    "after a write, the same request reads from the primary; the next request from the replica",
    async () => {
      const db = defineData({ url, replicas: [otherSpelling(url)], migrations: dir, models });
      try {
        await seeded(db);
        trace();
        const quiet = { threshold: 5, report: () => undefined };
        await runCollecting(quiet, async () => {
          await db.users.first();
          const team = await db.teams.insert({ name: "New" });
          expect((await db.teams.find(team.id))?.name).toBe("New");
        });
        await runCollecting(quiet, async () => {
          await db.teams.count();
        });
        expect(nodes()).toEqual(["replica 1", "primary", "primary", "replica 1"]);
      } finally {
        await db.close();
      }
    },
  );

  test.skipIf(skip)("a replica that cannot be reached is skipped; reads still answer from the primary", async () => {
    const db = defineData({
      url,
      replicas: [deadReplica(url), otherSpelling(url)],
      pool: { timeout: 2 },
      migrations: dir,
      models,
    });
    try {
      await seeded(db);
      trace();
      for (let i = 0; i < 4; i++) expect(await db.users.count()).toBe(5);
      expect(nodes()).toEqual(["replica 1", "primary", "replica 2", "replica 2", "replica 2"]);
      expect(
        records.some(
          (record) =>
            record.message.includes("replica 1 (localhost:1) cannot be reached") ||
            record.message.includes("replica 1 (127.0.0.1:1) cannot be reached"),
        ),
      ).toBe(true);
    } finally {
      await db.close();
    }
  });

  test.skipIf(skip)("the pool never opens more than max connections", async () => {
    const db = defineData({ url, pool: { max: 2, idleTimeout: "1m", maxAge: "10m" }, migrations: dir, models });
    try {
      const rows = await Promise.all(
        Array.from({ length: 6 }, () => db.sql<{ pid: number }>`SELECT pg_backend_pid() AS pid, pg_sleep(${0.05})`),
      );
      const pids = new Set(rows.map((found) => found[0]?.pid));
      expect(pids.size).toBeGreaterThan(0);
      expect(pids.size).toBeLessThanOrEqual(2);
    } finally {
      await db.close();
    }
  });

  test.skipIf(skip)("the N+1 check sees $n placeholders as one shape", async () => {
    const db = defineData({ url, migrations: dir, models });
    try {
      await seeded(db);
      const error = await expectNoNPlusOne(async () => {
        for (const user of await db.users.all()) await db.posts.where({ userId: user.id }).all();
      }).catch((caught: unknown) => caught);
      expect(error instanceof Error ? error.message : "").toContain('db.users.with("posts")');
      const loaded = await expectNoNPlusOne(() => db.users.with("posts").all());
      expect(loaded.map((user) => user.posts.length)).toEqual([1, 1, 1, 1, 1]);
      await db.rollback();
    } finally {
      await db.close();
    }
  });
});
