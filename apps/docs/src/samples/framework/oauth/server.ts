// app/server.ts
import { defineServer } from "whippet-lang/app";
import { github, google, oauth } from "whippet-lang-oauth";
import { db } from "../app/db";

const env = (name: string) => Bun.env[name] ?? "";

/** The local user for a provider account: created on first sign-in, keyed by provider and the provider's id. */
function userFor(provider: string, accountId: string, name: string | null): number {
  const row = db
    .query<{ user_id: number }, [string, string]>("SELECT user_id FROM accounts WHERE provider = ? AND account_id = ?")
    .get(provider, accountId);
  if (row) return row.user_id;
  const user = db.query<{ id: number }, [string]>("INSERT INTO users (name, role) VALUES (?, 'staff') RETURNING id");
  const id = user.get(name ?? "New user")?.id ?? 0;
  db.query("INSERT INTO accounts (provider, account_id, user_id) VALUES (?, ?, ?)").run(provider, accountId, id);
  return id;
}

export default defineServer((app) =>
  app
    .use(
      oauth({
        secret: env("WHIPPET_SECRET"), // the same secret as whippet.config.ts
        redirectBase: env("PUBLIC_ORIGIN"), // "https://example.com": callbacks are /auth/<provider>/callback
        providers: [
          github({ clientId: env("GITHUB_CLIENT_ID"), clientSecret: env("GITHUB_CLIENT_SECRET") }),
          google({ clientId: env("GOOGLE_CLIENT_ID"), clientSecret: env("GOOGLE_CLIENT_SECRET") }),
        ],
        errorPath: "/login", // failures go to /login?error=<id>
        onSignIn: async ({ provider, profile, session }) => {
          // Key accounts by provider and id, never by email address.
          await session.set({ userId: userFor(provider, profile.id, profile.name) });
          return "/account";
        },
      }),
    )
    .post("/logout", async ({ session, redirect }) => {
      await session.clear();
      return redirect("/", 303);
    }),
);
