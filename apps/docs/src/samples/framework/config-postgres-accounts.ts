// whippet.config.ts: accounts and sessions in Postgres, shared by every machine
import { defineConfig } from "whippet-lang/config";
import { postgresAccountStore } from "whippet-lang/accounts";
import { defineData } from "whippet-lang/data";
import { postgresSessionStore } from "whippet-lang/session";

// The app's data object; app/db.ts in a real app, with its models.
const db = defineData({ url: Bun.env.DATABASE_URL ?? "", models: {} });

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  site: { url: "https://example.com" },
  email: { from: "Acme <hello@example.com>" },
  // The tables whippet_users, whippet_tokens and whippet_sessions are created on first use.
  session: { store: postgresSessionStore(db), maxAge: "8h" },
  accounts: { store: postgresAccountStore(db) },
});
