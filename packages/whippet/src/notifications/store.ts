/**
 * Where the database channel keeps notifications (decision 0578): a `whippet_notifications` table in SQLite (its
 * table comes from `notificationsModel`, so `whippet make:migration` can own it too), or memory in development and
 * tests. The inbox API reads them back per user.
 */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createTablesSql } from "../data/schema";
import { notificationsModel } from "./model";

/**
 * One stored notification. `Data` is what its notification's `toDatabase` answers, when the inbox was listed with
 * `{ type: notification }` (decision 0903); `unknown` otherwise.
 *
 * @example
 * ```ts
 * const item: StoredNotification = { id: "n1", userId: "42", type: "invoice.paid", data: {}, createdAt: 0, readAt: null };
 * ```
 */
export interface StoredNotification<Data = unknown> {
  readonly id: string;
  readonly userId: string;
  /** The notification's name. */
  readonly type: string;
  /** What `toDatabase` returned. */
  readonly data: Data;
  readonly createdAt: number;
  readonly readAt: number | null;
}

/**
 * Which notifications to list.
 *
 * @example
 * ```ts
 * const query: InboxQuery = { unread: true, limit: 20 };
 * ```
 */
export interface InboxQuery {
  /** Only unread ones. */
  readonly unread?: boolean;
  /** At most this many, newest first. Default 50, at most 500. */
  readonly limit?: number;
  /** Only those created before this time (ms), to page back. */
  readonly before?: number;
}

/**
 * What a store lists: an {@link InboxQuery}, and the notification's name when only one kind is listed.
 *
 * @example
 * ```ts
 * const query: StoreQuery = { unread: true, type: "invoice.paid" };
 * ```
 */
export interface StoreQuery extends InboxQuery {
  readonly type?: string;
}

/**
 * A notification store. The memory and SQLite stores answer at once; the Postgres store (decision 0900) answers
 * promises, so callers always await.
 *
 * @example
 * ```ts
 * const store: NotificationStore = memoryNotifications();
 * ```
 */
export interface NotificationStore {
  add(item: StoredNotification): void | Promise<void>;
  list(userId: string, query: StoreQuery): StoredNotification[] | Promise<StoredNotification[]>;
  countUnread(userId: string): number | Promise<number>;
  /** Marks the given ids (or all) read; answers how many changed. */
  markRead(userId: string, ids: readonly string[] | null, now: number): number | Promise<number>;
  /** Deletes the given ids (or all); answers how many. */
  remove(userId: string, ids: readonly string[] | null): number | Promise<number>;
  close(): void;
}

/** The `limit` of a query, 1 to 500 (default 50). Internal. */
export const limitOf = (query: InboxQuery): number => Math.max(1, Math.min(500, Math.trunc(query.limit ?? 50)));

/**
 * Notifications in memory.
 *
 * @example
 * ```ts
 * const store = memoryNotifications();
 * ```
 */
export function memoryNotifications(): NotificationStore {
  let items: StoredNotification[] = [];
  const pick = (userId: string, ids: readonly string[] | null) => (item: StoredNotification) =>
    item.userId === userId && (ids === null || ids.includes(item.id));
  return {
    add(item) {
      items.push(item);
    },
    list(userId, query) {
      return items
        .filter(
          (item) =>
            item.userId === userId &&
            (query.unread !== true || item.readAt === null) &&
            (query.type === undefined || item.type === query.type) &&
            (query.before === undefined || item.createdAt < query.before),
        )
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limitOf(query));
    },
    countUnread(userId) {
      return items.filter((item) => item.userId === userId && item.readAt === null).length;
    },
    markRead(userId, ids, now) {
      const matches = pick(userId, ids);
      let changed = 0;
      items = items.map((item) => {
        if (!matches(item) || item.readAt !== null) return item;
        changed += 1;
        return { ...item, readAt: now };
      });
      return changed;
    },
    remove(userId, ids) {
      const matches = pick(userId, ids);
      const before = items.length;
      items = items.filter((item) => !matches(item));
      return before - items.length;
    },
    close() {
      items = [];
    },
  };
}

interface Row {
  id: string;
  user_id: string;
  type: string;
  data: string;
  created_at: number;
  read_at: number | null;
}

const fromRow = (row: Row): StoredNotification => ({
  id: row.id,
  userId: row.user_id,
  type: row.type,
  data: JSON.parse(row.data),
  createdAt: row.created_at,
  readAt: row.read_at,
});

/**
 * Notifications in a SQLite table.
 *
 * @example
 * ```ts
 * const store = sqliteNotifications("data/whippet.sqlite");
 * ```
 */
export function sqliteNotifications(path: string | Database): NotificationStore {
  const own = typeof path === "string";
  let db: Database;
  if (typeof path === "string") {
    if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
    db = new Database(path, { create: true });
    db.run("PRAGMA journal_mode = WAL");
    db.run("PRAGMA busy_timeout = 5000");
  } else {
    db = path;
  }
  // Created from the model when missing; a migration made from the same model may have created it already.
  if (db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(notificationsModel.name) === null) {
    for (const statement of createTablesSql([notificationsModel], "sqlite")) db.run(statement);
  }
  const insert = db.query<null, [string, string, string, string, number, number | null]>(
    "INSERT INTO whippet_notifications (id, user_id, type, data, created_at, read_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const unread = db.query<{ count: number }, [string]>(
    "SELECT COUNT(*) AS count FROM whippet_notifications WHERE user_id = ? AND read_at IS NULL",
  );
  const scoped = (ids: readonly string[] | null): [string, string[]] =>
    ids === null ? ["", []] : [` AND id IN (${ids.map(() => "?").join(", ") || "NULL"})`, [...ids]];
  return {
    add(item) {
      insert.run(item.id, item.userId, item.type, JSON.stringify(item.data), item.createdAt, item.readAt);
    },
    list(userId, query) {
      const where = ["user_id = ?"];
      const params: (string | number)[] = [userId];
      if (query.unread === true) where.push("read_at IS NULL");
      if (query.type !== undefined) {
        where.push("type = ?");
        params.push(query.type);
      }
      if (query.before !== undefined) {
        where.push("created_at < ?");
        params.push(query.before);
      }
      params.push(limitOf(query));
      return db
        .query<Row, (string | number)[]>(
          `SELECT * FROM whippet_notifications WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`,
        )
        .all(...params)
        .map(fromRow);
    },
    countUnread(userId) {
      return unread.get(userId)?.count ?? 0;
    },
    markRead(userId, ids, now) {
      const [extra, params] = scoped(ids);
      return db
        .query<null, (string | number)[]>(
          `UPDATE whippet_notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL${extra}`,
        )
        .run(now, userId, ...params).changes;
    },
    remove(userId, ids) {
      const [extra, params] = scoped(ids);
      return db
        .query<null, string[]>(`DELETE FROM whippet_notifications WHERE user_id = ?${extra}`)
        .run(userId, ...params).changes;
    },
    close() {
      if (own) db.close();
    },
  };
}
