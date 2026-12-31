/**
 * The example site's users, as a model (decision 0558): `defineModel` describes the table with `t` schemas and
 * `defineData` queries it. The database lives in memory, like the users did before, so the example still runs
 * with no setup: the table comes straight from the model and the two demo users are inserted on first use.
 */
import { t } from "elysia";
import { createTablesSql, defineData, defineModel, type RowOf } from "whippet-lang/data";
import { defineDatabase } from "whippet-lang/db";

export const users = defineModel("users", {
  columns: {
    id: t.Integer(),
    name: t.String({ maxLength: 100 }),
    bio: t.String({ maxLength: 500 }),
    email: t.String({ format: "email", maxLength: 254 }),
  },
  indexes: [{ columns: ["email"], unique: true }],
});

/** A user of the example site. */
export type User = RowOf<typeof users>;

/** The demo users, inserted on first use and given to the accounts store by `app/accounts.ts`. */
export const seedUsers: readonly User[] = [
  { id: 1, name: "Ada Lovelace", bio: "Wrote the first published program.", email: "ada@example.com" },
  { id: 2, name: "Grace Hopper", bio: "Built the first compiler.", email: "grace@example.com" },
];

/**
 * DEMO ONLY. Every user shares one password, from `DEMO_PASSWORD` or the fixed value below, so the example runs
 * with no setup; `app/accounts.ts` gives it to the accounts store. A real app lets people choose their own.
 */
export const DEMO_PASSWORD = Bun.env.DEMO_PASSWORD ?? "demo-password";

const database = defineDatabase({ path: ":memory:", migrate: "manual" });
const db = defineData({ database, models: { users } });

// Created once per process: an in-memory database starts empty.
let ready: Promise<unknown> | undefined;
function open(): Promise<unknown> {
  ready ??= (async () => {
    for (const statement of createTablesSql([users], "sqlite")) database.sqlite.run(statement);
    await db.users.insertMany(seedUsers);
  })();
  return ready;
}

/** Every user, for the index page. */
export async function listUsers(): Promise<User[]> {
  await open();
  return db.users.orderBy("id").all();
}

/** The user with `id`, or `null`; pages turn that into a 404 with `?? notFound()`. */
export async function findUser(id: number): Promise<User | null> {
  await open();
  return db.users.find(id);
}

/** Throws on purpose: the `/oops` page calls it to show `error.whip`. */
export function failOnPurpose(): string {
  throw new Error("The /oops page fails on purpose.");
}
