import { createTablesSql, defineData } from "whippet-lang/data";
import { defineDatabase } from "whippet-lang/db";
import { posts } from "./models";

// An in-memory SQLite database created from the models, so the example needs no setup. A real app points
// `path` at a file and runs `whippet make:migration` and `whippet db migrate`.
const database = defineDatabase({ path: ":memory:", migrate: "manual" });
for (const statement of createTablesSql([posts], "sqlite")) database.sqlite.run(statement);

/** The app's data object: `db.posts`. */
const db = defineData({ database, models: { posts } });
export default db;

/** Empties the posts table between browser tests. */
export function clearPosts(): void {
  database.sqlite.run("DELETE FROM posts");
}
