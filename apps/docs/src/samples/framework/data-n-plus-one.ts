// A load that runs one query per user: in development, Whippet warns about it
import db from "./data-db";

export async function slow() {
  const people = await db.users.all();
  for (const user of people) {
    // Runs once per user: N+1 queries
    const written = await db.posts.where({ userId: user.id }).all();
    console.log(user.name, written.length);
  }
}

// The fix the warning suggests: one query for the users, one for all their posts
export async function fast() {
  const people = await db.users.with("posts").all();
  for (const user of people) console.log(user.name, user.posts.length);
}
