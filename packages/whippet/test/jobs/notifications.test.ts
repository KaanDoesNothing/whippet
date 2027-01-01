/**
 * Notifications (decisions 0577 and 0578): the mail, database and push channels, queued notifications as jobs,
 * the inbox API on memory and SQLite stores, and the `notifications` option.
 */
import { afterAll, afterEach, beforeEach, describe, expect, expectTypeOf, test } from "bun:test";
import { Database } from "bun:sqlite";
import { defineData } from "../../src/data/index";
import { configureMailer, defineMailer, mailer } from "../../src/email/mailer";
import { memoryBackend } from "../../src/jobs/memory";
import { jobsState } from "../../src/jobs/state";
import { runJobs } from "../../src/jobs/worker";
import { setupNotifications } from "../../src/notifications/config";
import {
  configureNotifications,
  countUnread,
  defineNotification,
  deleteNotifications,
  listNotifications,
  mailMessage,
  markAsRead,
  notificationStore,
  notify,
} from "../../src/notifications/notify";
import {
  memoryNotifications,
  sqliteNotifications,
  type NotificationStore,
  type StoredNotification,
} from "../../src/notifications/store";
import { subscribeTopics } from "../../src/realtime/hub";
import { setJobsClock } from "../../src/jobs/enqueue";
import Welcome from "../email/fixtures/Welcome.whip";

interface User {
  readonly id: number;
  readonly email: string;
  readonly name: string;
}
const ada: User = { id: 1, email: "ada@example.com", name: "Ada" };
const bob: User = { id: 2, email: "bob@example.com", name: "Bob" };

let clock = 1000;
beforeEach(() => {
  clock = 1000;
  setJobsClock(() => (clock += 1));
  jobsState().backend = memoryBackend();
  configureNotifications(memoryNotifications());
  configureMailer(defineMailer({ from: "hi@acme.test", transport: "test" }));
});
afterEach(() => {
  setJobsClock(null);
  configureMailer(null);
});

describe("defineNotification", () => {
  test("refuses bad names, channels, and mail without toMail", () => {
    expect(() => defineNotification({ name: "has space", via: ["database"] })).toThrow("`name` must be letters");
    expect(() => defineNotification({ name: "n", via: [] })).toThrow("`via` lists one or more");
    expect(() => defineNotification({ name: "n", via: ["sms" as "mail"] })).toThrow("`via` lists one or more");
    expect(() => defineNotification({ name: "n", via: ["mail"] })).toThrow("the mail channel needs `toMail");
  });
});

describe("notify", () => {
  test("sends over mail, database and push, in that order of effects", async () => {
    const welcome = defineNotification<{ link: string }, User>({
      name: "account.welcome",
      via: ["database", "mail", "push"],
      toMail: (user, data) => mailMessage(Welcome, { name: user.name, link: data.link }),
      toDatabase: (user) => ({ text: `Welcome, ${user.name}` }),
    });
    const pushed: unknown[] = [];
    const stop = subscribeTopics(["notifications:1", "notifications:2"], (message) => pushed.push(message.detail));
    await notify([ada, bob], welcome, { link: "https://x.test/a" });
    stop();
    expect(mailer().outbox?.messages.map((entry) => entry.message.to[0]?.address)).toEqual([
      "ada@example.com",
      "bob@example.com",
    ]);
    const [stored] = await listNotifications(ada);
    expect(stored).toMatchObject({
      userId: "1",
      type: "account.welcome",
      data: { text: "Welcome, Ada" },
      readAt: null,
    });
    expect(pushed).toEqual([
      { type: "account.welcome", id: stored?.id },
      { type: "account.welcome", id: (await listNotifications(2))[0]?.id },
    ]);
  });

  test("custom push topics and details, data kept as is, and errors for users without email", async () => {
    const shipped = defineNotification<{ order: number }>({
      name: "order.shipped",
      via: ["database", "push"],
      toPush: (_, data) => ({ topic: `orders:${String(data.order)}`, detail: { status: "shipped" } }),
    });
    const pushed: unknown[] = [];
    const stop = subscribeTopics(["orders:9"], (message) => pushed.push(message.detail));
    await notify(ada, shipped, { order: 9 });
    stop();
    expect(pushed).toEqual([{ status: "shipped" }]);
    expect((await listNotifications(ada))[0]?.data).toEqual({ order: 9 });
    const ping = defineNotification({ name: "ping", via: ["database"] });
    await notify({ id: "u-3" }, ping);
    expect((await listNotifications("u-3"))[0]?.data).toBeNull();
    const mailed = defineNotification({
      name: "mailed",
      via: ["mail"],
      toMail: () => mailMessage(Welcome, { name: "x", link: "y" }),
    });
    await expect(notify({ id: 4 }, mailed)).rejects.toThrow("user 4 has no `email` for the mail channel");
    const bad = defineNotification({ name: "bad", via: ["database"], toDatabase: () => new Date() });
    await expect(notify(ada, bad)).rejects.toThrow("toDatabase is a Date");
    // mailMessage may name its own recipient.
    const copied = defineNotification({
      name: "copied",
      via: ["mail"],
      toMail: () => mailMessage(Welcome, { name: "x", link: "y" }, { to: "audit@example.com" }),
    });
    await notify(ada, copied);
    expect(mailer().outbox?.last("audit@example.com")).toBeDefined();
  });

  test("a queued notification is one job per user, delivered by a worker", async () => {
    const digest = defineNotification<{ count: number }, User>({
      name: "digest",
      via: ["database"],
      queued: true,
      retries: 1,
      backoff: 1,
      timeout: 5,
    });
    await notify([ada, bob], digest, { count: 3 });
    expect(await listNotifications(ada)).toHaveLength(0);
    const waiting = await jobsState().backend.list("waiting", 5);
    expect(waiting.map((job) => job.name)).toEqual(["notification:digest", "notification:digest"]);
    expect(await runJobs()).toEqual({ done: 2, retried: 0, failed: 0 });
    expect((await listNotifications(bob))[0]?.data).toEqual({ count: 3 });
    const withDate = { ...ada, joined: new Date() };
    await expect(notify(withDate, digest, { count: 1 })).rejects.toThrow("is a Date");
  });
});

const postgresUrl = Bun.env.WHIPPET_TEST_POSTGRES_URL ?? "";
const skipPostgres = postgresUrl === "";
const databases: { close(): Promise<void> }[] = [];
afterAll(async () => {
  for (const db of databases) await db.close();
});
function postgres() {
  const db = defineData({ url: postgresUrl, models: {} });
  databases.push(db);
  return db;
}

// One contract for every store (decision 0900). The Postgres table is shared between runs, so each run starts by
// deleting its users' rows, through the store.
describe.each([
  ["memory", (): NotificationStore => memoryNotifications(), false],
  ["sqlite", (): NotificationStore => sqliteNotifications(":memory:"), false],
  [
    skipPostgres
      ? "postgres (skipped: set WHIPPET_TEST_POSTGRES_URL to a database this test may write to)"
      : "postgres",
    (): NotificationStore => setupNotifications({ database: postgres() }, { root: process.cwd(), production: true }),
    skipPostgres,
  ],
] as const)("the inbox on %s", (_, make, skip) => {
  test.skipIf(skip)(
    "lists newest first, pages, counts unread, marks read and deletes only the user's own",
    async () => {
      configureNotifications(make());
      await deleteNotifications(ada);
      await deleteNotifications(bob);
      const note = defineNotification<{ n: number }>({ name: "note", via: ["database"] });
      for (const n of [1, 2, 3]) await notify(ada, note, { n });
      await notify(bob, note, { n: 9 });
      expect((await listNotifications(ada)).map((item) => item.data)).toEqual([{ n: 3 }, { n: 2 }, { n: 1 }]);
      const [newest, middle] = await listNotifications(ada);
      expect(await listNotifications(ada, { limit: 1 })).toHaveLength(1);
      expect((await listNotifications(ada, { before: newest?.createdAt ?? 0 })).map((item) => item.data)).toEqual([
        { n: 2 },
        { n: 1 },
      ]);
      expect(await countUnread(ada)).toBe(3);
      // Bob's id does not touch Ada's notification.
      expect(await markAsRead(bob, [newest?.id ?? ""])).toBe(0);
      expect(await markAsRead(ada, [newest?.id ?? ""])).toBe(1);
      expect(await markAsRead(ada, [newest?.id ?? ""])).toBe(0);
      expect((await listNotifications(ada, { unread: true })).map((item) => item.data)).toEqual([{ n: 2 }, { n: 1 }]);
      expect((await listNotifications(ada))[0]?.readAt).toBeNumber();
      expect(await markAsRead(ada, [])).toBe(0);
      expect(await deleteNotifications(ada, [middle?.id ?? ""])).toBe(1);
      expect(await markAsRead(ada)).toBe(1);
      expect(await countUnread(ada)).toBe(0);
      expect(await deleteNotifications(ada)).toBe(2);
      expect(await countUnread(bob)).toBe(1);
      notificationStore().close();
    },
  );
});

describe("setupNotifications", () => {
  test("picks memory, a file, or the app's SQLite database", () => {
    const root = process.cwd();
    expect(setupNotifications(undefined, { root, production: false })).toBeDefined();
    const db = new Database(":memory:");
    const store = setupNotifications({ database: { sqlite: db } }, { root, production: true });
    void store.add({ id: "x", userId: "1", type: "t", data: {}, createdAt: 1, readAt: null });
    expect(db.query("SELECT COUNT(*) AS n FROM whippet_notifications").get()).toEqual({ n: 1 });
    store.close();
    db.close();
    setupNotifications({ database: ":memory:" }, { root, production: false }).close();
    expect(() => setupNotifications({ database: 42 as never }, { root, production: false })).toThrow(
      "whippet: notifications.database: must be",
    );
  });
});

describe("postgres notifications", () => {
  test("refuses a SQLite data object and a table made with INTEGER times", async () => {
    const root = process.cwd();
    const sqlite = defineData({ url: "sqlite://:memory:", models: {} });
    expect(() => setupNotifications({ database: sqlite }, { root, production: false })).toThrow(
      "a SQLite defineData object has no handle to share",
    );
    await sqlite.close();
    // A table made by a migration from notificationsModel: Postgres INTEGER is 32 bits.
    const sql = (strings: TemplateStringsArray) =>
      Promise.resolve(strings.join("").includes("information_schema") ? [{ data_type: "integer" }] : []);
    const fake = {
      dialect: "postgres" as const,
      sql: sql as never,
      transaction: <T>(fn: (tx: { readonly sql: never }) => Promise<T>) => fn({ sql: sql as never }),
    };
    const store = setupNotifications({ database: fake }, { root, production: false });
    await expect(Promise.resolve(store.countUnread("1"))).rejects.toThrow(
      "whippet_notifications.created_at is integer, too small for times in milliseconds. Run: ALTER TABLE",
    );
  });

  test.skipIf(skipPostgres)("a second process on the same database reads the same inbox", async () => {
    const root = process.cwd();
    const first = setupNotifications({ database: postgres() }, { root, production: true });
    const id = crypto.randomUUID();
    await first.add({ id, userId: id, type: "t", data: { a: [1] }, createdAt: Date.now(), readAt: null });
    const second = setupNotifications({ database: postgres() }, { root, production: true });
    const [stored] = await second.list(id, {});
    expect(stored).toMatchObject({ id, data: { a: [1] }, readAt: null });
    expect(await second.remove(id, null)).toBe(1);
  });
});

describe("a typed inbox (decision 0903)", () => {
  test.each([
    ["memory", (): NotificationStore => memoryNotifications()],
    ["sqlite", (): NotificationStore => sqliteNotifications(":memory:")],
    ...(skipPostgres
      ? []
      : [
          [
            "postgres",
            (): NotificationStore =>
              setupNotifications({ database: postgres() }, { root: process.cwd(), production: true }),
          ] as const,
        ]),
  ])("lists one notification's entries on %s, with data typed by toDatabase", async (_, make) => {
    configureNotifications(make());
    await deleteNotifications(ada);
    const mentioned = defineNotification<{ by: string }, User, { text: string }>({
      name: "mentioned",
      via: ["database"],
      toDatabase: (_, data) => ({ text: `${data.by} mentioned you` }),
    });
    // Without explicit types, they are inferred from the callbacks.
    const counted = defineNotification({
      name: "counted",
      via: ["database"],
      toDatabase: (_: User, data: { n: number }) => ({ double: data.n * 2 }),
    });
    const plain = defineNotification<{ by: string }>({ name: "plain", via: ["database"] });
    await notify(ada, mentioned, { by: "Bob" });
    await notify(ada, counted, { n: 2 });
    await notify(ada, plain, { by: "Eve" });

    const mentions = await listNotifications(ada, { type: mentioned, unread: true });
    expectTypeOf(mentions).toEqualTypeOf<StoredNotification<{ text: string }>[]>();
    expect(mentions.map((item) => item.data.text)).toEqual(["Bob mentioned you"]);
    const counts = await listNotifications(ada, { type: counted });
    expectTypeOf(counts).toEqualTypeOf<StoredNotification<{ double: number }>[]>();
    expect(counts.map((item) => item.data.double)).toEqual([4]);
    // Untyped notifications and the whole inbox stay `unknown`, as before.
    expectTypeOf(await listNotifications(ada, { type: plain })).toEqualTypeOf<StoredNotification[]>();
    const all = await listNotifications(ada);
    expectTypeOf(all).toEqualTypeOf<StoredNotification[]>();
    expect(all.map((item) => item.type)).toEqual(["plain", "counted", "mentioned"]);
  });
});

describe("notificationStore", () => {
  test("starts in memory when nothing was configured", async () => {
    Reflect.deleteProperty(globalThis, Symbol.for("whippet.notifications.store"));
    expect(await countUnread(1)).toBe(0);
  });
});
