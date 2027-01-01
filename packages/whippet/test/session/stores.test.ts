import { Database } from "bun:sqlite";
import { afterAll, describe, expect, setSystemTime, test } from "bun:test";
import { defineData, ident } from "../../src/data/index";
import type { Session } from "../../src/index";
import {
  memorySessionStore,
  postgresSessionStore,
  sqliteSessionStore,
  type SessionStore,
} from "../../src/session/index";

// Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
const data = (value: object) => value as Session;
const NOW = new Date("2027-01-01T00:00:00Z");

function behavesLikeAStore(name: string, create: () => SessionStore, skip = false) {
  describe(name, () => {
    test.skipIf(skip)("stores, reads and deletes a session", async () => {
      setSystemTime(NOW);
      try {
        const store = create();
        const session = { data: data({ userId: 1 }), expiresAt: NOW.getTime() + 1000 };
        await store.set("id", session);
        expect(await store.get("id")).toEqual(session);
        expect(await store.get("other")).toBeFalsy();
        await store.delete("id");
        expect(await store.get("id")).toBeFalsy();
      } finally {
        setSystemTime();
      }
    });

    test.skipIf(skip)("overwrites a session with the same id", async () => {
      const store = create();
      await store.set("id", { data: data({ n: 1 }), expiresAt: Date.now() + 1000 });
      await store.set("id", { data: data({ n: 2 }), expiresAt: Date.now() + 2000 });
      expect((await store.get("id"))?.data).toEqual(data({ n: 2 }));
    });

    test.skipIf(skip)("never returns an expired session", async () => {
      setSystemTime(NOW);
      try {
        const store = create();
        await store.set("id", { data: data({}), expiresAt: NOW.getTime() + 1000 });
        setSystemTime(new Date(NOW.getTime() + 1000));
        expect(await store.get("id")).toBeFalsy();
      } finally {
        setSystemTime();
      }
    });

    test.skipIf(skip)("returned data is a copy", async () => {
      const store = create();
      const stored = { userId: 1 };
      await store.set("id", { data: data(stored), expiresAt: Date.now() + 1000 });
      stored.userId = 2;
      expect((await store.get("id"))?.data).toEqual(data({ userId: 1 }));
    });
  });
}

behavesLikeAStore("memorySessionStore", memorySessionStore);
behavesLikeAStore("sqliteSessionStore", () => sqliteSessionStore(new Database(":memory:")));

describe("memorySessionStore cleanup", () => {
  test("sweeps expired sessions at most once a minute when writing", () => {
    setSystemTime(NOW);
    try {
      const store = memorySessionStore();
      void store.set("a", { data: data({}), expiresAt: NOW.getTime() + 1000 });
      expect(store.size).toBe(1);
      setSystemTime(new Date(NOW.getTime() + 30_000));
      void store.set("b", { data: data({}), expiresAt: NOW.getTime() + 600_000 });
      expect(store.size).toBe(2); // Swept on the first write; the next sweep is a minute later.
      setSystemTime(new Date(NOW.getTime() + 61_000));
      void store.set("c", { data: data({}), expiresAt: NOW.getTime() + 600_000 });
      expect(store.size).toBe(2);
    } finally {
      setSystemTime();
    }
  });
});

describe("sqliteSessionStore", () => {
  test("keeps sessions in the given table and survives a new store on the same database", async () => {
    const db = new Database(":memory:");
    await sqliteSessionStore(db, { table: "sessions" }).set("id", {
      data: data({ a: 1 }),
      expiresAt: Date.now() + 1000,
    });
    expect(await sqliteSessionStore(db, { table: "sessions" }).get("id")).toEqual({
      data: data({ a: 1 }),
      expiresAt: expect.any(Number) as number,
    });
    expect(db.query("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 1 });
  });

  test("refuses unsafe table names", () => {
    expect(() => sqliteSessionStore(new Database(":memory:"), { table: "x; DROP TABLE users" })).toThrow(
      'must be letters, digits and "_"',
    );
  });

  test("deletes expired rows on cleanup() and at most once a minute on writes", async () => {
    setSystemTime(NOW);
    try {
      const db = new Database(":memory:");
      const store = sqliteSessionStore(db);
      const count = () => db.query<{ n: number }, []>("SELECT count(*) AS n FROM whippet_sessions").get()?.n;
      await store.set("old", { data: data({}), expiresAt: NOW.getTime() + 1000 });
      setSystemTime(new Date(NOW.getTime() + 2000));
      await store.set("new", { data: data({}), expiresAt: NOW.getTime() + 600_000 });
      expect(count()).toBe(2); // The first write's sweep ran before "old" expired.
      store.cleanup();
      expect(count()).toBe(1);
      await store.set("old2", { data: data({}), expiresAt: NOW.getTime() + 3000 });
      setSystemTime(new Date(NOW.getTime() + 70_000));
      await store.set("x", { data: data({}), expiresAt: NOW.getTime() + 600_000 });
      expect(count()).toBe(2);
    } finally {
      setSystemTime();
    }
  });
});

const postgresUrl = Bun.env.WHIPPET_TEST_POSTGRES_URL ?? "";
const skipPostgres = postgresUrl === "";
const reason = "skipped: set WHIPPET_TEST_POSTGRES_URL to a Postgres database this test may write to";
const databases: { close(): Promise<void> }[] = [];
afterAll(async () => {
  for (const db of databases) await db.close();
});
function postgres() {
  const db = defineData({ url: postgresUrl, models: {} });
  databases.push(db);
  return db;
}
/** A table of its own per store, so tests on one database never share rows. */
const tableName = () => `sessions_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

behavesLikeAStore(
  skipPostgres ? `postgresSessionStore (${reason})` : "postgresSessionStore",
  () => postgresSessionStore(postgres(), { table: tableName() }),
  skipPostgres,
);

describe("postgresSessionStore", () => {
  test("refuses SQLite data objects and unsafe table names", () => {
    const sqlite = defineData({ url: "sqlite://:memory:", models: {} });
    expect(() => postgresSessionStore(sqlite)).toThrow("postgresSessionStore(db): db must be");
    const pg = defineData({ url: "postgres://nobody@127.0.0.1:1/none", models: {} });
    expect(() => postgresSessionStore(pg, { table: "x; DROP TABLE users" })).toThrow('must be letters, digits and "_"');
    expect(() => postgresSessionStore(pg, { table: "x".repeat(51) })).toThrow('must be letters, digits and "_"');
  });

  test.skipIf(skipPostgres)("reads and writes on the primary of a data object with replicas", async () => {
    const primary = postgres();
    const replica = {
      dialect: "postgres" as const,
      sql: () => Promise.reject(new Error("a replica was asked")),
      transaction: () => Promise.reject(new Error("a replica was asked")),
      primary,
    };
    const store = postgresSessionStore(replica, { table: tableName() });
    await store.set("id", { data: data({ a: 1 }), expiresAt: Date.now() + 1000 });
    expect((await store.get("id"))?.data).toEqual(data({ a: 1 }));
  });

  test.skipIf(skipPostgres)("keeps sessions in its table, shared by a second store, and cleans up", async () => {
    setSystemTime(NOW);
    try {
      const db = postgres();
      const table = tableName();
      const store = postgresSessionStore(db, { table });
      await store.set("old", { data: data({ a: 1 }), expiresAt: NOW.getTime() + 1000 });
      // Another process on the same database reads it.
      expect(await postgresSessionStore(postgres(), { table }).get("old")).toEqual({
        data: data({ a: 1 }),
        expiresAt: NOW.getTime() + 1000,
      });
      const count = async () => Number((await db.sql<{ n: string }>`SELECT count(*) AS n FROM ${ident(table)}`)[0]?.n);
      setSystemTime(new Date(NOW.getTime() + 2000));
      await store.set("new", { data: data({}), expiresAt: NOW.getTime() + 600_000 });
      expect(await count()).toBe(2); // The first write's sweep ran before "old" expired.
      await store.cleanup();
      expect(await count()).toBe(1);
      await store.set("old2", { data: data({}), expiresAt: NOW.getTime() + 3000 });
      setSystemTime(new Date(NOW.getTime() + 70_000));
      await store.set("x", { data: data({}), expiresAt: NOW.getTime() + 600_000 });
      expect(await count()).toBe(2);
      await store.delete("x");
      expect(await count()).toBe(1);
    } finally {
      setSystemTime();
    }
  });
});
