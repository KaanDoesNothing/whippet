/**
 * OAuth sign-in through the accounts system (decision 0564): `whippet-lang-oauth` proves who the visitor is at
 * GitHub or Google, and this bridge finds or creates their account and signs them in with the same session
 * handling and hooks as any other method.
 */
import { accountsRuntime, attachedTo } from "./runtime";
import { hashToken } from "./tokens";
import type { AccountUser } from "./types";

/**
 * The part of `whippet-lang-oauth`'s sign-in event the bridge reads.
 *
 * @example
 * ```ts
 * const event: OAuthSignIn = { provider: "github", profile, request };
 * ```
 */
export interface OAuthSignIn {
  readonly provider: string;
  readonly profile: {
    readonly id: string;
    readonly email: string | null;
    readonly emailVerified: boolean;
    readonly name: string | null;
  };
  readonly request: Request;
}

/**
 * Options of {@link oauthSignIn}.
 *
 * @example
 * ```ts
 * const options: OAuthSignInOptions = { createUsers: false };
 * ```
 */
export interface OAuthSignInOptions {
  /** Create an account for a new visitor with a verified address. Default `true`. */
  readonly createUsers?: boolean;
  /** Link a provider account to an existing account with the same verified address. Default `true`. */
  readonly linkByEmail?: boolean;
}

/**
 * Makes the `onSignIn` of `whippet-lang-oauth` sign visitors in to their accounts: by an earlier link to the
 * provider account, else by a verified email address (linking it), else by creating an account.
 *
 * @example
 * ```ts
 * import { oauthModule, github } from "whippet-lang-oauth";
 * import { oauthSignIn } from "whippet-lang/accounts";
 *
 * export default defineConfig({
 *   accounts: true,
 *   modules: [oauthModule({ providers: [github({ clientId, clientSecret })], onSignIn: oauthSignIn() })],
 * });
 * ```
 */
export function oauthSignIn(options: OAuthSignInOptions = {}): (event: OAuthSignIn) => Promise<string | undefined> {
  return async (event) => {
    const runtime = accountsRuntime();
    const store = runtime.config.store;
    const attached = attachedTo(event.request);
    if (attached === undefined)
      throw new Error("whippet: accounts: the OAuth callback ran outside the Whippet plugin.");
    const identity = await hashToken(`${event.provider}:${event.profile.id}`);
    const linked = await store.findToken("identity", identity);
    let user: AccountUser | null = linked === null ? null : await store.findUserById(linked.userId);
    const email = event.profile.emailVerified ? event.profile.email : null;
    if (user === null && email !== null) {
      const existing = await store.findUserByEmail(email);
      if (existing !== null && options.linkByEmail !== false) user = existing;
      if (existing === null && options.createUsers !== false) {
        user = await store.createUser({
          email,
          name: event.profile.name ?? email,
          passwordHash: null,
          emailVerifiedAt: Date.now(),
        });
      }
      if (user !== null) {
        await store.saveToken({
          kind: "identity",
          hash: identity,
          userId: user.id,
          expiresAt: null,
          createdAt: Date.now(),
          lastUsedAt: null,
          name: event.provider,
          scopes: [],
          data: {},
        });
      }
    }
    // The OAuth package shows its generic failure page for a thrown error.
    if (user === null) throw new Error(`whippet: accounts: no account for this ${event.provider} sign-in.`);
    const outcome = await runtime.signInUser({ request: event.request, ctx: attached.ctx }, user, event.provider);
    return outcome.kind === "redirect" ? outcome.to : undefined;
  };
}
