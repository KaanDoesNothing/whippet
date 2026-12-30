import { defineConfig } from "whippet-lang/config";
import { sqliteStore } from "whippet-lang/session";
import { db } from "./app/db";

export default defineConfig({
  // At least 32 random bytes. create-whippet wrote one into .env, which Bun loads and git ignores.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // `true` adds Tailwind CSS to every page (needs tailwindcss, @tailwindcss/postcss and postcss).
  tailwind: false,
  // Sessions live in the whippet_sessions table; the cookie holds only a random id. Signing out deletes the row,
  // so a stolen cookie stops working at once. `rolling` extends a session while it is used.
  session: { store: sqliteStore(db), maxAge: "8h", rolling: true },
});
