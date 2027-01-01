/**
 * The tracker's database. SQLite by default: `TRACKER_DATABASE_PATH`, or data/tracker.sqlite in the project. With a
 * `postgres://` `DATABASE_URL` the tables live in Postgres instead, migrated from app/db/postgres (a migrations folder
 * is for one database), and so do the accounts, sessions and notifications (app/accounts.ts, whippet.config.ts).
 */
import { defineData } from "whippet-lang/data";
import { defineDatabase } from "whippet-lang/db";
import { models } from "./models";

/**
 * The SQLite file: without a Postgres `DATABASE_URL`, accounts, sessions, notifications and every table of the
 * models. One machine owns it, so it applies new migrations as it starts.
 */
export const database = defineDatabase({
  path: Bun.env.TRACKER_DATABASE_PATH ?? "data/tracker.sqlite",
  migrate: "always",
});

const url = Bun.env.DATABASE_URL;

/** `db.issues` and the rest, typed from the models. `whippet db` and `whippet make:migration` load this export. */
const db = url?.startsWith("postgres")
  ? defineData({ url, models, migrations: "app/db/postgres" })
  : defineData({ database, models });
export default db;

/** The data object's type, for helpers that take `db` or a transaction. */
export type Data = typeof db;
