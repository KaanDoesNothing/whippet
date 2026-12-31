// Anywhere on the server: every call returns a promise of typed rows
import { sql } from "whippet-lang/data";
import db from "./data-db";

export async function examples(email: string, page: number) {
  const user = await db.users.where({ email }).first(); // User | null
  const one = await db.users.find(1);
  const admins = await db.users.all({ where: { role: "admin" }, orderBy: { name: "asc" }, limit: 10 });
  const recent = await db.posts
    .where({ published: true, createdAt: { gte: new Date(Date.now() - 86_400_000) } })
    .count();

  // One page: { rows, total, page, pages }
  const listing = await db.users.orderBy("name").paginate(page, 20);

  // Relations load with one query each for the whole result: no N+1
  const withPosts = await db.users.with("posts", "team").where({ role: "admin" }).all();
  const firstTitle = withPosts[0]?.posts[0]?.title; // string | undefined

  const ada = await db.users.insert({ email: "ada@example.com", name: "Ada" });
  await db.users.update(ada.id, { bio: "Wrote the first program." });
  await db.posts.where({ userId: ada.id, published: false }).delete();
  await db.users.delete(ada.id); // sets deletedAt: users has softDeletes

  // Several writes, all or nothing
  await db.transaction(async (tx) => {
    const team = await tx.teams.insert({ name: "Core" });
    await tx.users.where({ id: [1, 2] }).update({ teamId: team.id });
  });

  // The escape hatch: every ${value} is a parameter, never SQL text
  const counts = await db.sql<{ userId: number; n: number }>`
    SELECT "userId", COUNT(*) AS n FROM posts WHERE "createdAt" > ${new Date("2026-01-01")} GROUP BY "userId"`;
  const matches = await db.users.where(sql`lower("name") LIKE ${"%" + email.toLowerCase() + "%"}`).all();

  return { user, one, admins, recent, listing, firstTitle, counts, matches };
}
