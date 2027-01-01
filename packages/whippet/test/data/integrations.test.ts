/**
 * The data layer's links to other modules: model events through `whippet-lang/events` (decision 0555) and the
 * notifications table as a model (decision 0578).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { addListener, clearListeners } from "../../src/events/listeners";
import { defineEvent, defineListener } from "../../src/events/define";
import { createTablesSql } from "../../src/data/schema";
import { notificationsModel } from "../../src/notifications/model";
import { sqliteNotifications } from "../../src/notifications/store";
import { testData } from "../../src/test/index";
import { models } from "./fixtures";

afterEach(() => {
  clearListeners();
});

describe("model events in whippet-lang/events", () => {
  test("emit model:<name>.<event> with the ids after the commit", async () => {
    const heard: unknown[] = [];
    const created = defineEvent("model:teams.created");
    addListener(
      "teams-created",
      defineListener(created, (payload) => heard.push(payload)),
    );
    const db = testData(models);
    const team = await db.teams.insert({ name: "Core" });
    expect(heard).toEqual([{ model: "teams", event: "created", ids: [team.id] }]);
  });
});

describe("notificationsModel", () => {
  test("the store creates its table from the model, and the generator writes the same table", async () => {
    const sqlite = new Database(":memory:");
    const store = sqliteNotifications(sqlite);
    await store.add({ id: "n1", userId: "7", type: "hello", data: { a: 1 }, createdAt: 1, readAt: null });
    expect(await store.countUnread("7")).toBe(1);
    // A second store on the same database finds the table and leaves it alone.
    expect(await sqliteNotifications(sqlite).countUnread("7")).toBe(1);
    const sql = createTablesSql([notificationsModel], "sqlite").join("\n");
    expect(sql).toContain('CREATE TABLE "whippet_notifications"');
    expect(sql).toContain(
      'CREATE INDEX "whippet_notifications_user" ON "whippet_notifications" ("user_id", "created_at")',
    );
    sqlite.close();
  });
});
