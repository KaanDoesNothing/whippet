/**
 * The app's SQLite database (bun:sqlite, built into Bun) and its models, through `whippet-lang/data`. The tables
 * come from the migrations in app/db/migrations, which `whippet make:migration` writes from app/models.ts;
 * `whippet db status` lists them. Sessions and accounts live in the database too: see whippet.config.ts.
 */
import { defineData } from "whippet-lang/data";
import { defineDatabase } from "whippet-lang/db";
import { notes } from "./models";

/**
 * `DATABASE_PATH`, or app.sqlite in the folder the server runs from. Git ignores *.sqlite files. One server owns
 * this file, so it applies new migrations as it starts; with several servers, set `migrate: "manual"` and run
 * `whippet db migrate` once per deploy.
 */
export const database = defineDatabase({ path: Bun.env.DATABASE_PATH ?? "app.sqlite", migrate: "always" });

/** `db.notes`, typed from the model. `whippet db` and `whippet make:migration` load this default export. */
const db = defineData({ database, models: { notes } });
export default db;

/** A note, as the notes page lists it. */
export interface Note {
  readonly id: number;
  readonly text: string;
  readonly createdAt: Date;
}

/** The user's notes, newest first. */
export async function listNotes(userId: string): Promise<Note[]> {
  return db.notes.where({ userId }).orderBy("createdAt", "desc").orderBy("id", "desc").all();
}

/** Saves a note for the user. */
export async function addNote(userId: string, text: string): Promise<void> {
  await db.notes.insert({ userId, text });
}
