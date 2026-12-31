/**
 * Notifications (decisions 0577 and 0578): the mail, database and push channels, queued notifications as jobs,
 * the inbox API on memory and SQLite stores, and the `notifications` option.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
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
import { memoryNotifications, sqliteNotifications, type NotificationStore } from "../../src/notifications/store";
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
    const [stored] = listNotifications(ada);
    expect(stored).toMatchObject({
      userId: "1",
      type: "account.welcome",
      data: { text: "Welcome, Ada" },
      readAt: null,
    });
    expect(pushed).toEqual([
      { type: "account.welcome", id: stored?.id },
      { type: "account.welcome", id: listNotifications(2)[0]?.id },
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
    expect(listNotifications(ada)[0]?.data).toEqual({ order: 9 });
    const ping = defineNotification({ name: "ping", via: ["database"] });
    await notify({ id: "u-3" }, ping);
    expect(listNotifications("u-3")[0]?.data).toBeNull();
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
    expect(listNotifications(ada)).toHaveLength(0);
    const waiting = await jobsState().backend.list("waiting", 5);
    expect(waiting.map((job) => job.name)).toEqual(["notification:digest", "notification:digest"]);
    expect(await runJobs()).toEqual({ done: 2, retried: 0, failed: 0 });
    expect(listNotifications(bob)[0]?.data).toEqual({ count: 3 });
    const withDate = { ...ada, joined: new Date() };
    await expect(notify(withDate, digest, { count: 1 })).rejects.toThrow("is a Date");
  });
});

describe.each([
  ["memory", (): NotificationStore => memoryNotifications()],
  ["sqlite", (): NotificationStore => sqliteNotifications(":memory:")],
])("the inbox on %s", (_, make) => {
  test("lists newest first, pages, counts unread, marks read and deletes only the user's own", async () => {
    configureNotifications(make());
    const note = defineNotification<{ n: number }>({ name: "note", via: ["database"] });
    for (const n of [1, 2, 3]) await notify(ada, note, { n });
    await notify(bob, note, { n: 9 });
    expect(listNotifications(ada).map((item) => item.data)).toEqual([{ n: 3 }, { n: 2 }, { n: 1 }]);
    const [newest, middle] = listNotifications(ada);
    expect(listNotifications(ada, { limit: 1 })).toHaveLength(1);
    expect(listNotifications(ada, { before: newest?.createdAt ?? 0 }).map((item) => item.data)).toEqual([
      { n: 2 },
      { n: 1 },
    ]);
    expect(countUnread(ada)).toBe(3);
    // Bob's id does not touch Ada's notification.
    expect(markAsRead(bob, [newest?.id ?? ""])).toBe(0);
    expect(markAsRead(ada, [newest?.id ?? ""])).toBe(1);
    expect(markAsRead(ada, [newest?.id ?? ""])).toBe(0);
    expect(listNotifications(ada, { unread: true }).map((item) => item.data)).toEqual([{ n: 2 }, { n: 1 }]);
    expect(listNotifications(ada)[0]?.readAt).toBeNumber();
    expect(markAsRead(ada, [])).toBe(0);
    expect(deleteNotifications(ada, [middle?.id ?? ""])).toBe(1);
    expect(markAsRead(ada)).toBe(1);
    expect(countUnread(ada)).toBe(0);
    expect(deleteNotifications(ada)).toBe(2);
    expect(countUnread(bob)).toBe(1);
    notificationStore().close();
  });
});

describe("setupNotifications", () => {
  test("picks memory, a file, or the app's database", () => {
    const root = process.cwd();
    expect(setupNotifications(undefined, { root, production: false })).toBeDefined();
    const db = new Database(":memory:");
    const store = setupNotifications({ database: { sqlite: db } }, { root, production: true });
    store.add({ id: "x", userId: "1", type: "t", data: {}, createdAt: 1, readAt: null });
    expect(db.query("SELECT COUNT(*) AS n FROM whippet_notifications").get()).toEqual({ n: 1 });
    store.close();
    db.close();
    setupNotifications({ database: ":memory:" }, { root, production: false }).close();
    expect(() => setupNotifications({ database: 42 as never }, { root, production: false })).toThrow(
      "whippet: notifications.database: must be",
    );
  });
});

describe("notificationStore", () => {
  test("starts in memory when nothing was configured", () => {
    Reflect.deleteProperty(globalThis, Symbol.for("whippet.notifications.store"));
    expect(countUnread(1)).toBe(0);
  });
});
