/**
 * `whippet-lang/accounts` (decisions 0560 to 0569): sign-up, sign-in, sign-out, password reset, email
 * confirmation, remember me, account settings and personal API tokens, with ready pages that work without
 * JavaScript, hooks and replaceable handlers, extra sign-in methods, and authorization with gates and policies.
 * Turn it on with `accounts: true` in `whippet.config.ts`.
 *
 * @example
 * ```ts
 * import { defineConfig } from "whippet-lang/config";
 * import { magicLink, sqliteAccountStore } from "whippet-lang/accounts";
 * import db from "./app/db";
 *
 * export default defineConfig({
 *   secret: Bun.env.WHIPPET_SECRET ?? "",
 *   session: {},
 *   email: { from: "Acme <hello@acme.test>" },
 *   accounts: { store: sqliteAccountStore(db), providers: [magicLink()] },
 * });
 * ```
 */
export { currentUser, requireUser, type RequireUserOptions } from "./user";
export { authorize, can, defineGate, definePolicy, loadPolicies, policyData, resetAuthorization } from "./authorize";
export type { Gate, Policy, PolicyRules } from "./authorize";
export { defineAuthProvider, emailCode, magicLink } from "./providers";
export type { AuthProvider, Notice, ProviderField, ProviderInput, ProviderResult, ProviderTools } from "./providers";
export { memoryAccountStore, normalizeEmail, sqliteAccountStore, type SeedUser } from "./store";
export { postgresAccountStore } from "./postgres";
export type { AccountStore, AccountUser, MaybePromise, NewUser, TokenKind, TokenRecord, UserPatch } from "./types";
export type {
  AccountsEvent,
  AccountsHandlers,
  AccountsHooks,
  AfterResult,
  BeforeResult,
  HandlerEvent,
  SignInInput,
  SignInMethod,
  SignUpInput,
} from "./hooks";
export { DEFAULT_ROUTES, type AccountsOptions, type AccountsRoute } from "./options";
export { accountsPage, apiTokensPage, noticeText, type AccountsPage } from "./page-data";
export { accountForms } from "./forms";
export { oauthSignIn, type OAuthSignIn, type OAuthSignInOptions } from "./oauth";
export { GENERIC_FAILURE } from "./runtime";
export { Forbidden, Unauthorized, isForbidden, isUnauthorized } from "../server/forbidden";

import { accountsRuntime } from "./runtime";

/**
 * Resolves once emails and other work the accounts system started after a response are done. For tests that read
 * the outbox right after a post.
 *
 * @example
 * ```ts
 * await app.fetch("/auth/forgot-password", { method: "POST", body });
 * await accountsSettled();
 * mailer().outbox?.last("ada@example.com");
 * ```
 */
export function accountsSettled(): Promise<void> {
  return accountsRuntime().settled();
}
