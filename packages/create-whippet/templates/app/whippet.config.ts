import { defineConfig } from "whippet-lang/config";
import { sqliteAccountStore } from "whippet-lang/accounts";
import { sqliteSessionStore } from "whippet-lang/session";
import { database } from "./app/db";

export default defineConfig({
  // At least 32 random bytes. create-whippet wrote one into .env, which Bun loads and git ignores.
  secret: Bun.env.WHIPPET_SECRET ?? "",
  // `true` adds Tailwind CSS to every page (needs tailwindcss, @tailwindcss/postcss and postcss).
  tailwind: false,
  // Sessions live in the whippet_sessions table; the cookie holds only a random id. Signing out deletes the row,
  // so a stolen cookie stops working at once. `rolling` extends a session while it is used.
  session: { store: sqliteSessionStore(database.sqlite), maxAge: "8h", rolling: true },
  // The public address: links in emails use it. Set SITE_URL when you deploy.
  site: { url: Bun.env.SITE_URL ?? "http://localhost:3000" },
  // Password reset and confirmation links go by email. Until WHIPPET_EMAIL_TRANSPORT is set (such as
  // smtp://user:password@host:587 or resend://KEY), messages stay in memory: see them in DevTools, Emails.
  email: { from: "%APP_NAME% <hello@example.com>", transport: Bun.env.WHIPPET_EMAIL_TRANSPORT ?? "test" },
  // Accounts: ready pages for signing up (/signup) and in (/login), password reset, email confirmation,
  // remember me, settings (/auth/settings) and API tokens, with users in SQLite.
  accounts: {
    store: sqliteAccountStore(database),
    routes: { signIn: "/login", signUp: "/signup", signOut: "/logout" },
    redirects: { afterSignIn: "/notes", afterSignUp: "/notes" },
    session: (user) => ({ name: user.name }),
  },
});
