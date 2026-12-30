import { Database } from "bun:sqlite";

export const db = new Database("app.sqlite");

interface UserRow {
  readonly id: number;
  readonly name: string;
  readonly role: "admin" | "staff";
}

/** The user as stored now, or null when the account was deleted. */
export function findUser(id: number): UserRow | null {
  return db.query<UserRow, [number]>("SELECT id, name, role FROM users WHERE id = ?").get(id);
}

/** The current role, read on every check (never the copy in a session). */
export function currentRole(session: { userId: number }): UserRow["role"] | undefined {
  return findUser(session.userId)?.role;
}
