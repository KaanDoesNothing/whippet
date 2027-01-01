/**
 * The notification inbox (decision 0577): the Inbox component on /users/me lists the visitor's notifications, its
 * action sends one, which is stored and pushed on `notifications:<user id>` so open pages render again, and
 * "Mark all read" clears the count.
 */
import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { listNotifications } from "whippet-lang/notifications";
import { memoryBroker, setBroker, type PushMessage } from "whippet-lang/realtime";
import { callAction, createTestApp, signIn } from "whippet-lang/test";

const root = join(import.meta.dir, "..");

afterAll(() => {
  setBroker(memoryBroker());
});

test("the inbox shows, receives and marks notifications, and pushes each one", async () => {
  const pushed: PushMessage[] = [];
  const inner = memoryBroker();
  setBroker({
    publish(message) {
      pushed.push(message);
      return inner.publish(message);
    },
    subscribe: (deliver) => inner.subscribe(deliver),
  });
  const app = await createTestApp({ root });
  await signIn(app, { userId: "inbox-test", name: "Ada" });
  const page = await app.page("/users/me");
  expect(page.text("#inbox-title")).toBe("Notifications");
  expect(page.has("#no-notifications")).toBe(true);

  const sent = await callAction(app, { page: "/users/me", component: "Inbox" }, "sendHello");
  expect(sent.status).toBe(200);
  expect(sent.view?.text("#unread")).toBe("1 unread");
  expect(sent.view?.text("li.unread")).toMatch(/^Hello from the server at \d\d:\d\d:\d\d\.$/);
  const [stored] = await listNotifications("inbox-test");
  expect(pushed).toContainEqual({ topic: "notifications:inbox-test", detail: { type: "inbox.hello", id: stored?.id } });

  const read = await callAction(app, sent, "readAll");
  expect(read.view?.text("#unread")).toBe("0 unread");
  expect(read.view?.has("#read-all")).toBe(false);
});
