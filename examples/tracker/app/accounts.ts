/**
 * Accounts: the built-in sign-up, sign-in, email confirmation and password reset pages, with users next to the
 * models: in the SQLite file, or in Postgres with a `postgres://` `DATABASE_URL`. Each account gets a `people` row
 * (its public name and email) when it signs up, so lists load names with `with("author")`. Roles are not on the
 * account: they live in the members table, which the policies load (app/policies.ts).
 */
import {
  postgresAccountStore,
  sqliteAccountStore,
  type AccountsOptions,
  type AccountUser,
} from "whippet-lang/accounts";
import db, { database } from "./db";

/** The store, kept here for the seeder. */
export const accountStore = db.dialect === "postgres" ? postgresAccountStore(db) : sqliteAccountStore(database);

/** The public row of an account, created on its first sign-up or sign-in. */
export async function ensurePerson(user: Pick<AccountUser, "id" | "name" | "email">): Promise<void> {
  const found = await db.people.find(user.id);
  if (found === null) await db.people.insert({ id: user.id, name: user.name, email: user.email });
  else if (found.name !== user.name || found.email !== user.email)
    await db.people.update(user.id, { name: user.name, email: user.email });
}

export const accounts: AccountsOptions = {
  store: accountStore,
  routes: { signIn: "/login", signUp: "/signup", signOut: "/logout" },
  redirects: { afterSignIn: "/", afterSignUp: "/" },
  // Sign-in waits until the address is confirmed: the link arrives in the dev mailer (DevTools, Emails).
  verifyEmail: "required",
  session: (user) => ({ name: user.name }),
  // Personal tokens for the issues API (/api/issues): each ability a token may carry.
  apiTokens: { scopes: ["issues.list", "issues.show", "issues.update"] },
  hooks: {
    afterSignUp: async ({ user }) => {
      await ensurePerson(user);
      return {};
    },
    afterSignIn: async ({ user }) => {
      await ensurePerson(user);
      return {};
    },
  },
};
