import { Database } from "bun:sqlite";
import { describe, expect, setSystemTime, test } from "bun:test";
import type { Session } from "../../src/index";
import { memorySessionStore, sqliteSessionStore, type SessionStore } from "../../src/session/index";

// Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
const data = (value: object) => value as Session;
const NOW = new Date("2027-01-01T00:00:00Z");

function behavesLikeAStore(name: string, create: () => SessionStore) {
  describe(name, () => {
    test("stores, reads and deletes a session", async () => {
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

    test("overwrites a session with the same id", async () => {
      const store = create();
      await store.set("id", { data: data({ n: 1 }), expiresAt: Date.now() + 1000 });
      await store.set("id", { data: data({ n: 2 }), expiresAt: Date.now() + 2000 });
      expect((await store.get("id"))?.data).toEqual(data({ n: 2 }));
    });

    test("never returns an expired session", async () => {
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

    test("returned data is a copy", async () => {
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
