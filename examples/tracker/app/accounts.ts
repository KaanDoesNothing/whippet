/**
 * Accounts: the built-in sign-up, sign-in, email confirmation and password reset pages, with users in the SQLite
 * file. Each account gets a `people` row (its public name and email) when it signs up, so lists load names with
 * `with("author")`. The account's `data.teams` mirrors its memberships, because authorization rules are synchronous
 * and read only the stored user (see app/policies.ts and app/teams.ts).
 */
import { sqliteAccountStore, type AccountsOptions, type AccountUser } from "whippet-lang/accounts";
import { database } from "./db";
import db from "./db";
import type { Role } from "./models";

/** The store, kept here so membership changes can update `data.teams`. */
export const accountStore = sqliteAccountStore(database);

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

/** The roles an account holds, by team id, from `data.teams`. */
export function rolesOf(user: AccountUser | null): Readonly<Record<string, Role>> {
  const teams = user?.data.teams;
  if (typeof teams !== "object" || teams === null) return {};
  const roles: Record<string, Role> = {};
  for (const team of Object.keys(teams)) {
    const role: unknown = Reflect.get(teams, team);
    if (role === "owner" || role === "member" || role === "viewer") roles[team] = role;
  }
  return roles;
}
