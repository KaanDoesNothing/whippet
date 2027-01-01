/**
 * The `notifications` config option (decision 0578): where the database channel stores notifications.
 */
import type { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { DEFAULT_DATABASE } from "../jobs/config";
import type { PostgresDatabase } from "../session/postgres";
import { configureNotifications } from "./notify";
import { postgresNotifications } from "./postgres";
import { memoryNotifications, sqliteNotifications, type NotificationStore } from "./store";

/**
 * Options of `notifications`.
 *
 * @example
 * ```ts
 * import db from "./app/db";
 * const notifications: NotificationsOptions = { database: db };
 * ```
 */
export interface NotificationsOptions {
  /**
   * `"memory"`, a SQLite file relative to the root, the app's SQLite database (`defineDatabase`, anything with a
   * `sqlite` handle), or the app's Postgres data object (`defineData({ url: "postgres://..." })`, decision 0900).
   * Default: `"data/whippet.sqlite"` in production, `"memory"` otherwise.
   */
  readonly database?: string | { readonly sqlite: Database } | PostgresDatabase;
}

/**
 * A store made on first use (decision 0631): the default SQLite file is opened only when a notification is stored
 * or read, so an app without notifications neither creates the file nor keeps it open.
 */
function lazyNotifications(make: () => NotificationStore): NotificationStore {
  let made: NotificationStore | null = null;
  const store = (): NotificationStore => (made ??= make());
  return {
    add: (item) => store().add(item),
    list: (userId, query) => store().list(userId, query),
    countUnread: (userId) => store().countUnread(userId),
    markRead: (userId, ids, now) => store().markRead(userId, ids, now),
    remove: (userId, ids) => store().remove(userId, ids),
    close: () => {
      made?.close();
    },
  };
}

/**
 * Opens the notification store the option describes and makes it the process's store.
 *
 * @example
 * ```ts
 * const store = setupNotifications({}, { root, production: true });
 * ```
 */
export function setupNotifications(
  options: NotificationsOptions | undefined,
  context: { readonly root: string; readonly production: boolean },
): NotificationStore {
  const database = options?.database ?? (context.production ? DEFAULT_DATABASE : "memory");
  let store: NotificationStore;
  if (database === "memory") store = memoryNotifications();
  else if (typeof database === "string") {
    const path = database === ":memory:" ? database : resolve(context.root, database);
    store = lazyNotifications(() => sqliteNotifications(path));
  } else if (typeof database === "object" && "sqlite" in database) store = sqliteNotifications(database.sqlite);
  else if (typeof database === "object" && "dialect" in database && database.dialect === "postgres") {
    store = postgresNotifications(database);
  } else if (typeof database === "object" && "dialect" in database) {
    throw new TypeError(
      "whippet: notifications.database: a SQLite defineData object has no handle to share. Pass the defineDatabase(...) " +
        "it was made with, or a SQLite file path.",
    );
  } else {
    throw new TypeError(
      'whippet: notifications.database: must be "memory", a SQLite file path, the app\'s SQLite database, or a ' +
        'defineData({ url: "postgres://..." }) object. Fix the value.',
    );
  }
  configureNotifications(store);
  return store;
}
