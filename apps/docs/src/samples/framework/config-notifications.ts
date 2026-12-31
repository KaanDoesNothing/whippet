// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // A `whippet_notifications` table in this SQLite file; or pass the app's database from defineDatabase().
  notifications: { database: "data/app.sqlite" },
});
