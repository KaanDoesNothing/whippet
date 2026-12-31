// whippet.config.ts
import { defineConfig } from "whippet-lang/config";
import { sqliteAccountStore, type AccountsHandlers, type AccountsHooks } from "whippet-lang/accounts";
import { Database } from "bun:sqlite";

/** Your directory server; answers whether the password is right. */
declare function ldapBind(email: string, password: string): Promise<boolean>;
/** Your audit log. */
declare function audit(event: string, userId: string): Promise<void>;

const hooks: AccountsHooks = {
  // Change the input, add field errors, or refuse.
  beforeSignUp: (input) => {
    if (!input.email.endsWith("@acme.test")) return { errors: { email: "Use your work address." } };
    return { input: { ...input, name: input.name.trim() } };
  },
  // Side effects, and an optional redirect to a local path.
  afterSignUp: async ({ user }) => {
    await audit("sign-up", user.id);
    return { redirect: "/welcome" };
  },
  onFailedSignIn: ({ email }) => {
    console.warn(`Failed sign-in for ${email}`);
  },
};

const handlers: Partial<AccountsHandlers> = {
  // Check passwords against the directory; find the user in the store as usual.
  signIn: async ({ email, password }, event) =>
    (await ldapBind(email, password)) ? event.defaults.findUser({ email }, event) : null,
};

export default defineConfig({
  secret: Bun.env.WHIPPET_SECRET ?? "",
  session: {},
  site: { url: "https://example.com" },
  email: { from: "Acme <hello@acme.test>" },
  accounts: { store: sqliteAccountStore(new Database("app.sqlite")), hooks, handlers },
});
