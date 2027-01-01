/**
 * Notifications in Postgres (decision 0900), through the app's `defineData` object, so every process and machine
 * shares one inbox. The same `whippet_notifications` table as the SQLite store, with times as `bigint`
 * milliseconds and `data` as `jsonb`, created on first use like the account and session stores of 0896.
 */
import { join, param, sql, type Fragment } from "../data/sql";
import { createOnce, int8, json, postgresOnly, type PostgresDatabase } from "../session/postgres";
import { limitOf, type NotificationStore, type StoredNotification } from "./store";

interface Row {
  readonly id: string;
  readonly user_id: string;
  readonly type: string;
  readonly data: unknown;
  readonly created_at: unknown;
  readonly read_at: unknown;
}

const fromRow = (row: Row): StoredNotification => ({
  id: row.id,
  userId: row.user_id,
  type: row.type,
  data: json(row.data),
  createdAt: int8(row.created_at),
  readAt: row.read_at === null ? null : int8(row.read_at),
});

/** `AND id IN (...)` for the given ids, nothing for all, and no row for an empty list. */
const scoped = (ids: readonly string[] | null): Fragment =>
  ids === null
    ? sql``
    : ids.length === 0
      ? sql` AND FALSE`
      : sql` AND id IN (${join(
          ids.map((id) => sql`${id}`),
          ", ",
        )})`;

/**
 * Notifications in Postgres: what `notifications: { database: db }` makes for a `defineData({ url: "postgres://..." })`
 * object. Creates the table on first use when it is missing; a table made from `notificationsModel` by a migration
 * has `INTEGER` times, too small for milliseconds, and is refused with the statement that fixes it.
 *
 * @example
 * ```ts
 * import db from "./app/db"; // defineData({ url: Bun.env.DATABASE_URL, models })
 *
 * export default defineConfig({ notifications: { database: db } });
 * ```
 */
export function postgresNotifications(database: PostgresDatabase): NotificationStore {
  const db = postgresOnly(database, "notifications.database");
  const ready = createOnce(db, "whippet_notifications", async (tx) => {
    await tx`CREATE TABLE IF NOT EXISTS whippet_notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      data JSONB NOT NULL,
      created_at BIGINT NOT NULL,
      read_at BIGINT
    )`;
    await tx`CREATE INDEX IF NOT EXISTS whippet_notifications_user ON whippet_notifications (user_id, created_at)`;
    const [column] = await tx<{ data_type: string }>`SELECT data_type FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'whippet_notifications' AND column_name = 'created_at'`;
    if (column !== undefined && column.data_type !== "bigint") {
      throw new Error(
        `notifications.database: whippet_notifications.created_at is ${column.data_type}, too small for times in ` +
          "milliseconds. Run: ALTER TABLE whippet_notifications ALTER COLUMN created_at TYPE BIGINT, " +
          "ALTER COLUMN read_at TYPE BIGINT.",
      );
    }
  });
  const query = async <R>(strings: TemplateStringsArray, ...values: readonly unknown[]): Promise<R[]> => {
    await ready();
    return db.sql<R>(strings, ...values);
  };
  return {
    async add(item) {
      await query`INSERT INTO whippet_notifications (id, user_id, type, data, created_at, read_at)
        VALUES (${item.id}, ${item.userId}, ${item.type}, ${param(JSON.stringify(item.data), "jsonb")},
          ${item.createdAt}, ${item.readAt})`;
    },
    async list(userId, inbox) {
      const unread = inbox.unread === true ? sql` AND read_at IS NULL` : sql``;
      const before = inbox.before === undefined ? sql`` : sql` AND created_at < ${inbox.before}`;
      const type = inbox.type === undefined ? sql`` : sql` AND type = ${inbox.type}`;
      const rows =
        await query<Row>`SELECT * FROM whippet_notifications WHERE user_id = ${userId}${unread}${before}${type}
        ORDER BY created_at DESC LIMIT ${limitOf(inbox)}`;
      return rows.map(fromRow);
    },
    async countUnread(userId) {
      const [row] = await query<{ count: unknown }>`SELECT COUNT(*) AS count FROM whippet_notifications
        WHERE user_id = ${userId} AND read_at IS NULL`;
      return int8(row?.count ?? 0);
    },
    async markRead(userId, ids, now) {
      const rows = await query`UPDATE whippet_notifications SET read_at = ${now}
        WHERE user_id = ${userId} AND read_at IS NULL${scoped(ids)} RETURNING id`;
      return rows.length;
    },
    async remove(userId, ids) {
      const rows = await query`DELETE FROM whippet_notifications WHERE user_id = ${userId}${scoped(ids)} RETURNING id`;
      return rows.length;
    },
    close() {
      // The pool belongs to the app's data object, which closes it.
    },
  };
}
