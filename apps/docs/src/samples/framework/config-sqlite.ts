// whippet.config.ts
import { Database } from "bun:sqlite";
import { defineConfig } from "whippet-lang/config";
import { sqliteSessionStore } from "whippet-lang/session";

const db = new Database("app.sqlite");

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // Sessions live in the table whippet_sessions; the cookie holds only a random token.
  session: { store: sqliteSessionStore(db), maxAge: "8h" },
});
