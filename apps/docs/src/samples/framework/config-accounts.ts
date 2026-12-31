// whippet.config.ts
import { defineConfig } from "whippet-lang/config";
import { emailCode, magicLink, sqliteAccountStore } from "whippet-lang/accounts";
import { Database } from "bun:sqlite";

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  site: { url: "https://example.com" },
  email: { from: "Acme <hello@example.com>" },
  accounts: {
    // Users and tokens in SQLite; the tables are created on first use.
    store: sqliteAccountStore(new Database("app.sqlite")),
    // Move a page, or turn one off.
    routes: { signIn: "/login", signUp: "/join" },
    redirects: { afterSignIn: "/dashboard" },
    // Sign-in by emailed link or code, next to passwords.
    providers: [magicLink(), emailCode()],
    // Scopes users may give their API tokens.
    apiTokens: { scopes: ["posts:read", "posts:write"] },
    // Extra session fields, for the layout.
    session: (user) => ({ name: user.name }),
  },
});
