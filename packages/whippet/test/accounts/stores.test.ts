/**
 * The account store contract (decisions 0561 and 0896), run against every built-in store: memory, SQLite and, when
 * WHIPPET_TEST_POSTGRES_URL names a database the test may write to, Postgres.
 */
import { Database } from "bun:sqlite";
import { afterAll, describe, expect, test } from "bun:test";
import {
  memoryAccountStore,
  postgresAccountStore,
  sqliteAccountStore,
  type AccountStore,
  type TokenRecord,
} from "../../src/accounts/index";
import { defineData } from "../../src/data/index";
import { postgresSessionStore, type PostgresDatabase } from "../../src/session/index";
import { accountsApp, browser } from "./helpers";

const postgresUrl = Bun.env.WHIPPET_TEST_POSTGRES_URL ?? "";
const reason = "skipped: set WHIPPET_TEST_POSTGRES_URL to a Postgres database this test may write to";

/** A fresh address per test, so stores that share a database never collide. */
const address = (name: string) => `${name}-${crypto.randomUUID().slice(0, 8)}@Example.com`;

function token(userId: string, patch: Partial<TokenRecord> = {}): TokenRecord {
  return {
    kind: "api",
    hash: crypto.randomUUID(),
    userId,
    expiresAt: 4_102_444_800_000,
    createdAt: Date.now(),
    lastUsedAt: null,
    name: "CI",
    scopes: ["posts.list"],
    data: { attempts: 1, email: "x@example.com" },
    ...patch,
  };
}

function behavesLikeAnAccountStore(name: string, create: () => AccountStore, skip = false): void {
  describe(name, () => {
    test.skipIf(skip)("creates, finds, updates and deletes users, with unique addresses", async () => {
      const store = create();
      const email = address("ada");
      const ada = await store.createUser({ email, name: "Ada", passwordHash: "hash", data: { role: "admin" } });
      expect(ada).toMatchObject({
        email: email.toLowerCase(),
        name: "Ada",
        passwordHash: "hash",
        emailVerifiedAt: null,
        authVersion: 1,
        data: { role: "admin" },
      });
      if (ada === null) throw new Error("not created");
      expect(typeof ada.id).toBe("string");
      expect(typeof ada.createdAt).toBe("number");
      expect(await store.findUserById(ada.id)).toEqual(ada);
      expect(await store.findUserByEmail(` ${email.toUpperCase()} `)).toEqual(ada);
      expect(await store.findUserById("missing")).toBeNull();
      expect(await store.findUserByEmail(address("nobody"))).toBeNull();
      expect(await store.createUser({ email: email.toUpperCase(), name: "Again", passwordHash: null })).toBeNull();

      const verifiedAt = 1_767_225_600_000;
      const updated = await store.updateUser(ada.id, {
        name: "Ada L.",
        emailVerifiedAt: verifiedAt,
        authVersion: 2,
        passwordHash: null,
        data: { role: "editor", teams: [1, 2] },
      });
      expect(updated).toMatchObject({
        name: "Ada L.",
        emailVerifiedAt: verifiedAt,
        authVersion: 2,
        passwordHash: null,
      });
      expect(await store.findUserById(ada.id)).toEqual(updated);
      expect((await store.findUserById(ada.id))?.data).toEqual({ role: "editor", teams: [1, 2] });

      const other = await store.createUser({ email: address("bo"), name: "Bo", passwordHash: null });
      if (other === null) throw new Error("not created");
      expect(await store.updateUser(other.id, { email: email })).toBeNull(); // taken
      const moved = address("bo-new");
      expect((await store.updateUser(other.id, { email: moved }))?.email).toBe(moved.toLowerCase());
      expect(await store.updateUser("missing", { name: "x" })).toBeNull();

      await store.deleteUser(ada.id);
      expect(await store.findUserById(ada.id)).toBeNull();
      expect(await store.findUserByEmail(email)).toBeNull();
    });

    test.skipIf(skip)("saves, finds, updates, lists and deletes tokens", async () => {
      const store = create();
      const user = await store.createUser({ email: address("tokens"), name: "T", passwordHash: null });
      if (user === null) throw new Error("not created");
      const first = token(user.id, { createdAt: 1000 });
      const second = token(user.id, { createdAt: 2000, name: null, scopes: [], data: {}, expiresAt: null });
      const reset = token(user.id, { kind: "reset" });
      for (const item of [first, second, reset]) await store.saveToken(item);
      expect(await store.findToken("api", first.hash)).toEqual(first);
      expect(await store.findToken("reset", first.hash)).toBeNull();
      expect(await store.listTokens(user.id, "api")).toEqual([first, second]);

      await store.updateToken("api", first.hash, { lastUsedAt: 5000 });
      expect(await store.findToken("api", first.hash)).toEqual({ ...first, lastUsedAt: 5000 });
      await store.updateToken("api", first.hash, { data: { attempts: 2 } });
      expect(await store.findToken("api", first.hash)).toEqual({ ...first, lastUsedAt: 5000, data: { attempts: 2 } });
      await store.updateToken("api", "missing", { lastUsedAt: 1 });

      // Saving the same kind and hash again replaces it.
      await store.saveToken({ ...second, name: "renamed" });
      expect((await store.findToken("api", second.hash))?.name).toBe("renamed");

      await store.deleteToken("api", first.hash);
      expect(await store.findToken("api", first.hash)).toBeNull();
      await store.deleteTokens(user.id, "api");
      expect(await store.listTokens(user.id, "api")).toEqual([]);
      expect(await store.findToken("reset", reset.hash)).toEqual(reset);

      // A deleted user takes its tokens along.
      await store.deleteUser(user.id);
      expect(await store.findToken("reset", reset.hash)).toBeNull();
    });
  });
}

behavesLikeAnAccountStore("memoryAccountStore", () => memoryAccountStore());
behavesLikeAnAccountStore("sqliteAccountStore", () => sqliteAccountStore(new Database(":memory:")));

const databases: { close(): Promise<void> }[] = [];
afterAll(async () => {
  for (const db of databases) await db.close();
});

/** A data object on the test database, closed after the file. */
function postgres() {
  const db = defineData({ url: postgresUrl, models: {} });
  databases.push(db);
  return db;
}

behavesLikeAnAccountStore(
  postgresUrl === "" ? `postgresAccountStore (${reason})` : "postgresAccountStore",
  () => postgresAccountStore(postgres()),
  postgresUrl === "",
);

describe("postgresAccountStore", () => {
  test("refuses anything but a Postgres data object", () => {
    const sqlite = defineData({ url: "sqlite://:memory:", models: {} });
    expect(() => postgresAccountStore(sqlite)).toThrow(
      'postgresAccountStore(db): db must be a defineData({ url: "postgres://..." })',
    );
    expect(() => postgresAccountStore(null as unknown as PostgresDatabase)).toThrow("postgresAccountStore(db)");
  });

  test.skipIf(postgresUrl === "")(
    "stores starting together create the tables once, and a failure is retried",
    async () => {
      const db = postgres();
      await db.sql`DROP TABLE IF EXISTS whippet_tokens`;
      await db.sql`DROP TABLE IF EXISTS whippet_users`;
      const stores = Array.from({ length: 4 }, () => postgresAccountStore(postgres()));
      const created = await Promise.all(
        stores.map(async (store, index) =>
          store.createUser({ email: address(`p${String(index)}`), name: "P", passwordHash: null }),
        ),
      );
      expect(created.every((user) => user !== null)).toBe(true);

      let calls = 0;
      const flaky: PostgresDatabase = {
        dialect: "postgres",
        sql: (strings, ...values) => db.sql(strings, ...values),
        transaction: (fn) => {
          calls += 1;
          return calls === 1 ? Promise.reject(new Error("connection refused")) : db.transaction(fn);
        },
      };
      const store = postgresAccountStore(flaky);
      await expect(store.findUserById("x")).rejects.toThrow("connection refused");
      expect(await store.findUserById("x")).toBeNull();
    },
  );

  test.skipIf(postgresUrl === "")("an app with accounts and sessions in Postgres only", async () => {
    const db = postgres();
    const app = accountsApp(
      { store: postgresAccountStore(db) },
      { session: { store: postgresSessionStore(db), maxAge: "1h" } },
    );
    const email = address("app").toLowerCase();
    const visitor = browser(app);
    const signUp = await visitor.post("/auth/sign-up", { name: "Ada", email, password: "correct horse battery" });
    expect(signUp.status).toBe(303);
    expect(await visitor.text("/auth/settings")).toContain(email);
    // A second browser signs in with the stored password; signing out everywhere ends the first one's session.
    const other = browser(app);
    await other.post("/auth/sign-in", { email, password: "correct horse battery" });
    expect(await other.text("/auth/settings")).toContain(email);
    await other.post("/auth/settings/sign-out-everywhere");
    expect((await visitor.get("/auth/settings")).headers.get("location")).toBe("/auth/sign-in");
  });
});
