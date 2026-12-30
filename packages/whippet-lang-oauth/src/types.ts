/**
 * The shapes shared by the providers and the plugin.
 */

/**
 * Who signed in, in the same shape for every provider. Key accounts by `provider` and `id`, never by `email`:
 * an address can change owner, and only `emailVerified` says the provider checked it.
 *
 * @example
 * ```ts
 * const profile: OAuthProfile = {
 *   id: "583231", email: "octocat@github.com", emailVerified: true, name: "The Octocat",
 *   avatarUrl: "https://avatars.githubusercontent.com/u/583231", raw: { login: "octocat" },
 * };
 * ```
 */
export interface OAuthProfile {
  /** The user's stable id at the provider: GitHub's numeric id as a string, or the OpenID Connect `sub`. */
  readonly id: string;
  /** An email address, or `null`. GitHub gives the primary address only when it is verified. */
  readonly email: string | null;
  /** Whether the provider says it verified `email`. */
  readonly emailVerified: boolean;
  readonly name: string | null;
  readonly avatarUrl: string | null;
  /** Everything the provider returned about the user (GitHub's `/user`, or the ID token and userinfo claims). */
  readonly raw: Readonly<Record<string, unknown>>;
}

/**
 * The tokens of a completed sign-in. They are handed to `onSignIn` only: never logged, never put in a URL, and
 * not stored anywhere unless `onSignIn` stores them. Most apps need none of them after reading the profile.
 *
 * @example
 * ```ts
 * const tokens: OAuthTokens = {
 *   accessToken: "gho_...", tokenType: "bearer", scope: "read:user,user:email",
 *   expiresIn: null, refreshToken: null, idToken: null,
 * };
 * ```
 */
export interface OAuthTokens {
  readonly accessToken: string;
  readonly tokenType: string;
  readonly scope: string | null;
  /** Seconds until the access token expires, when the provider says. */
  readonly expiresIn: number | null;
  readonly refreshToken: string | null;
  /** The raw OpenID Connect ID token, already verified. */
  readonly idToken: string | null;
}

/**
 * What the plugin passes to a provider to build the authorization URL.
 *
 * @example
 * ```ts
 * const start: StartInput = { redirectUri, state, challenge, nonce };
 * ```
 */
export interface StartInput {
  readonly redirectUri: string;
  readonly state: string;
  readonly challenge: string;
  readonly nonce: string;
}

/**
 * What the plugin passes to a provider once the browser comes back with a code.
 *
 * @example
 * ```ts
 * const finish: FinishInput = { code, verifier, redirectUri, nonce, iss: query.get("iss"), now: Date.now() };
 * ```
 */
export interface FinishInput {
  readonly code: string;
  readonly verifier: string;
  readonly redirectUri: string;
  readonly nonce: string;
  /** The authorization response's `iss` parameter (RFC 9207), when the provider sent one. */
  readonly iss: string | null;
  readonly now: number;
}

/**
 * A sign-in provider, made by `github()`, `google()` or `oidc()`. Its id is the path segment: `/auth/github`.
 *
 * @example
 * ```ts
 * const providers: OAuthProvider[] = [github({ clientId, clientSecret })];
 * ```
 */
export interface OAuthProvider {
  /** Letters, digits, `-` and `_`; used in the paths `/auth/<id>` and `/auth/<id>/callback`. */
  readonly id: string;
  /** The URL to send the browser to. */
  authorizationUrl(input: StartInput): Promise<URL>;
  /** Exchanges the code (with the PKCE verifier), verifies what needs verifying and loads the profile. */
  finish(input: FinishInput): Promise<{ readonly profile: OAuthProfile; readonly tokens: OAuthTokens }>;
}
