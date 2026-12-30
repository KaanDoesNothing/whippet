/**
 * The app's SQLite database (bun:sqlite, built into Bun). Sessions live in it too: see whippet.config.ts.
 */
import { Database } from "bun:sqlite";

/** `DATABASE_PATH`, or app.sqlite in the folder the server runs from. Git ignores *.sqlite files. */
export const db = new Database(Bun.env.DATABASE_PATH ?? "app.sqlite", { create: true, strict: true });

db.run("PRAGMA journal_mode = WAL");
db.run(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL
)`);
db.run(`CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`);

/** A note, as the notes page lists it. */
export interface Note {
  readonly id: number;
  readonly text: string;
  readonly createdAt: number;
}

/** Adds a user and returns their id, or `null` when the address is already taken. */
export function createUser(email: string, name: string, passwordHash: string): number | null {
  const row = db
    .query<{ id: number }, [string, string, string]>(
      "INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING id",
    )
    .get(email, name, passwordHash);
  return row?.id ?? null;
}

/** The user with `email` and their password hash, or `null` for an unknown address. */
export function findLogin(email: string): { id: number; name: string; passwordHash: string } | null {
  return db
    .query<{ id: number; name: string; passwordHash: string }, [string]>(
      "SELECT id, name, password_hash AS passwordHash FROM users WHERE email = ?",
    )
    .get(email);
}

/** The user's notes, newest first. */
export function listNotes(userId: number): Note[] {
  return db
    .query<Note, [number]>(
      "SELECT id, text, created_at AS createdAt FROM notes WHERE user_id = ? ORDER BY created_at DESC, id DESC",
    )
    .all(userId);
}

/** Saves a note for the user. */
export function addNote(userId: number, text: string): void {
  db.query("INSERT INTO notes (user_id, text, created_at) VALUES (?, ?, ?)").run(userId, text, Date.now());
}
