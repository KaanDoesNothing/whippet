import { db } from "./app/db";

/** Ends every session of a user, on every device: with sqliteSessionStore, a session is a row. */
export function signOutEverywhere(userId: number): void {
  db.query("DELETE FROM whippet_sessions WHERE json_extract(data, '$.userId') = ?").run(userId);
}
