/**
 * Accounts for the example site (decisions 0560 to 0569): the built-in sign-in, sign-up, password reset and
 * settings pages, at `/login` and `/logout` instead of under `/auth`. `whippet.config.ts` passes this to
 * `accounts`, so `examples/dropin` gets the same accounts through the same config.
 */
import { memoryAccountStore, type AccountsOptions } from "whippet-lang/accounts";
import { DEMO_PASSWORD, seedUsers } from "./users";

export const accounts: AccountsOptions = {
  // DEMO ONLY: the example's users, in memory, all with the demo password. A real app passes
  // `sqliteAccountStore(db)` and lets people sign up.
  store: memoryAccountStore({
    users: seedUsers.map((user) => ({
      id: String(user.id),
      email: user.email,
      name: user.name,
      password: DEMO_PASSWORD,
      verified: true,
    })),
  }),
  routes: { signIn: "/login", signOut: "/logout" },
  redirects: { afterSignIn: "/users/me" },
  // The layout greets the visitor by name, read from the session.
  session: (user) => ({ name: user.name }),
};
