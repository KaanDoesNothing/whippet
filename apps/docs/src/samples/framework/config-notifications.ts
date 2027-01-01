// whippet.config.ts
import { defineConfig } from "whippet-lang/config";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // A `whippet_notifications` table in this SQLite file; or pass the app's database: a defineDatabase() for
  // SQLite, or a defineData({ url: "postgres://..." }) object for Postgres.
  notifications: { database: "data/app.sqlite" },
});
