// app/listeners.ts: after a write commits. The hub also gets `model:users` with the ids, never the rows.
import db from "./data-db";

export const stop = db.users.on("created", async (change) => {
  for (const user of change.rows) await sendWelcome(user.email);
});

async function sendWelcome(email: string): Promise<void> {
  await Promise.resolve(email);
}
