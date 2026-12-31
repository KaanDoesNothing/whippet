/**
 * `whippet-lang-oauth`: sign in with GitHub, Google or any OpenID Connect provider, on top of Whippet's sessions
 * (decision 0006, decision 2). An experiment, like the rest of Whippet; not published.
 *
 * @example
 * ```ts
 * import { github, oauth } from "whippet-lang-oauth";
 *
 * app.use(
 *   oauth({
 *     secret: Bun.env.WHIPPET_SECRET!,
 *     redirectBase: "https://example.com",
 *     providers: [github({ clientId: Bun.env.GITHUB_CLIENT_ID!, clientSecret: Bun.env.GITHUB_CLIENT_SECRET! })],
 *     onSignIn: async ({ provider, profile, session }) => {
 *       await session.set({ userId: await userFor(provider, profile) });
 *     },
 *   }),
 * );
 * ```
 */
export { oauth, type OAuthOptions, type SignInEvent, type SignInFailure } from "./plugin";
export { oauthModule, type OAuthModuleOptions } from "./module";
export {
  github,
  google,
  oidc,
  type ClientOptions,
  type GitHubOptions,
  type GoogleOptions,
  type OidcOptions,
} from "./providers";
export type { FinishInput, OAuthProfile, OAuthProvider, OAuthTokens, StartInput } from "./types";
