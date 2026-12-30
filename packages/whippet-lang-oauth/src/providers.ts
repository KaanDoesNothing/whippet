/**
 * The providers: GitHub (OAuth 2.0 with PKCE, no OpenID Connect), Google and any OpenID Connect issuer
 * (decision 0244).
 */
import { cachedDiscovery } from "./discovery";
import { fetchJson, fetchJsonValue, OAuthError, secureUrl, stringField, type JsonObject } from "./http";
import { verifyIdToken } from "./jwt";
import { exchangeCode } from "./token";
import type { OAuthProfile, OAuthProvider } from "./types";

const PROVIDER_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * Options every provider takes.
 *
 * @example
 * ```ts
 * const options: ClientOptions = { clientId: Bun.env.GITHUB_CLIENT_ID ?? "", clientSecret: Bun.env.GITHUB_CLIENT_SECRET ?? "" };
 * ```
 */
export interface ClientOptions {
  readonly clientId: string;
  readonly clientSecret: string;
  /** Scopes to ask for. Each provider has a default that is enough for a profile and a verified email address. */
  readonly scopes?: readonly string[];
  /** Extra authorization request parameters, such as `{ prompt: "select_account" }`. Cannot replace the security ones. */
  readonly authorizationParams?: Readonly<Record<string, string>>;
}

/** Parameters the plugin sets itself; letting an option replace them would turn off PKCE, `state` or `nonce`. */
const RESERVED = new Set([
  "response_type",
  "client_id",
  "redirect_uri",
  "scope",
  "state",
  "code_challenge",
  "code_challenge_method",
  "nonce",
]);

function checkClient(options: ClientOptions, what: string): void {
  if (!options.clientId) throw new Error(`${what}: clientId is empty.`);
  if (!options.clientSecret) throw new Error(`${what}: clientSecret is empty.`);
  for (const name of Object.keys(options.authorizationParams ?? {})) {
    if (RESERVED.has(name)) throw new Error(`${what}: authorizationParams cannot set "${name}"; the plugin sets it.`);
  }
}

function checkId(id: string, what: string): string {
  if (!PROVIDER_ID.test(id)) {
    throw new Error(`${what}: id ${JSON.stringify(id)} must be lower-case letters, digits, "-" or "_".`);
  }
  return id;
}

function authorizationUrl(
  base: URL,
  params: Readonly<Record<string, string>>,
  extra: Readonly<Record<string, string>> | undefined,
): URL {
  const url = new URL(base);
  for (const [name, value] of Object.entries({ ...extra, ...params })) url.searchParams.set(name, value);
  return url;
}

/**
 * Options of {@link github}.
 *
 * @example
 * ```ts
 * const options: GitHubOptions = { clientId, clientSecret, scopes: ["read:user", "user:email"] };
 * ```
 */
export interface GitHubOptions extends ClientOptions {
  /** For GitHub Enterprise Server: its web address, such as `https://github.example.com`. Defaults to github.com. */
  readonly baseUrl?: string;
  /** For GitHub Enterprise Server: its REST API, such as `https://github.example.com/api/v3`. */
  readonly apiUrl?: string;
}

const GITHUB_API_VERSION = "2026-03-10";

/**
 * Sign in with GitHub, using an OAuth app (or a GitHub App's user authorization). The callback URL to register
 * at GitHub is `<redirectBase>/auth/github/callback`. The default scopes, `read:user` and `user:email`, give the
 * profile and the primary email address, which is reported only when GitHub has verified it.
 *
 * @example
 * ```ts
 * github({ clientId: Bun.env.GITHUB_CLIENT_ID!, clientSecret: Bun.env.GITHUB_CLIENT_SECRET! });
 * ```
 */
export function github(options: GitHubOptions): OAuthProvider {
  checkClient(options, "github()");
  const base = secureUrl(options.baseUrl ?? "https://github.com", "github({ baseUrl })");
  const api = secureUrl(options.apiUrl ?? "https://api.github.com", "github({ apiUrl })").href.replace(/\/$/, "");
  const authorize = new URL("login/oauth/authorize", base);
  const token = new URL("login/oauth/access_token", base);
  const scopes = options.scopes ?? ["read:user", "user:email"];

  const request = (accessToken: string): RequestInit => ({
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${accessToken}`,
      "user-agent": "whippet-lang-oauth",
      "x-github-api-version": GITHUB_API_VERSION,
    },
  });

  return {
    id: "github",
    authorizationUrl: (input) =>
      Promise.resolve(
        authorizationUrl(
          authorize,
          {
            response_type: "code",
            client_id: options.clientId,
            redirect_uri: input.redirectUri,
            scope: scopes.join(" "),
            state: input.state,
            code_challenge: input.challenge,
            code_challenge_method: "S256",
          },
          options.authorizationParams,
        ),
      ),
    async finish(input) {
      // GitHub does not send `iss`; one arriving here was added by someone else.
      if (input.iss !== null) throw new OAuthError("iss_unexpected");
      const tokens = await exchangeCode(
        token,
        { clientId: options.clientId, clientSecret: options.clientSecret, auth: "post" },
        input,
      );
      const user = await fetchJson(`${api}/user`, request(tokens.accessToken), "profile_failed");
      const id = user.id;
      if (typeof id !== "number" && typeof id !== "string") throw new OAuthError("profile_failed:no_id");
      const email = await primaryEmail(`${api}/user/emails`, request(tokens.accessToken));
      const profile: OAuthProfile = {
        id: String(id),
        email,
        emailVerified: email !== null,
        name: stringField(user, "name") ?? stringField(user, "login"),
        avatarUrl: stringField(user, "avatar_url"),
        raw: user,
      };
      return { profile, tokens };
    },
  };
}

/**
 * The primary address from `/user/emails`, only when verified. Without the `user:email` scope the request fails
 * and there is no address: the public one on `/user` may be unverified, so it is never used.
 */
async function primaryEmail(url: string, init: RequestInit): Promise<string | null> {
  let entries: unknown;
  try {
    entries = await fetchJsonValue(url, init, "profile_failed");
  } catch (error) {
    // 403 or 404 without the scope: no address, rather than no sign-in.
    if (error instanceof OAuthError && error.reason.startsWith("profile_failed:status_")) return null;
    throw error;
  }
  if (!Array.isArray(entries)) return null;
  for (const entry of entries as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    // Checked to be an object above.
    const { email, primary, verified } = entry as JsonObject;
    if (primary === true && verified === true && typeof email === "string") return email;
  }
  return null;
}

/**
 * Options of {@link oidc}.
 *
 * @example
 * ```ts
 * const options: OidcOptions = { id: "keycloak", issuer: "https://login.example.com/realms/main", clientId, clientSecret };
 * ```
 */
export interface OidcOptions extends ClientOptions {
  /** The path segment: `/auth/<id>`. Lower-case letters, digits, `-` and `_`. */
  readonly id: string;
  /** The issuer identifier, exactly as the provider's discovery document and ID tokens give it. */
  readonly issuer: string;
  /** Also load the userinfo endpoint and merge its claims (whose `sub` must match). Defaults to `true`. */
  readonly userinfo?: boolean;
}

/** Internal knobs that only `google()` needs. */
interface OidcExtras {
  /** More `iss` values to accept in ID tokens: Google signs some with `accounts.google.com`, without `https://`. */
  readonly issuerAliases?: readonly string[];
  /** Checks on the claims after validation, such as Google's hosted domain. */
  readonly checkClaims?: (claims: JsonObject) => void;
}

function oidcProvider(options: OidcOptions, what: string, extras: OidcExtras = {}): OAuthProvider {
  checkClient(options, what);
  const id = checkId(options.id, what);
  secureUrl(options.issuer, `${what} issuer`);
  const metadata = cachedDiscovery(options.issuer);
  const scopes = options.scopes ?? ["openid", "email", "profile"];
  if (!scopes.includes("openid")) throw new Error(`${what}: scopes must include "openid".`);

  return {
    id,
    async authorizationUrl(input) {
      const meta = await metadata();
      return authorizationUrl(
        meta.authorizationEndpoint,
        {
          response_type: "code",
          client_id: options.clientId,
          redirect_uri: input.redirectUri,
          scope: scopes.join(" "),
          state: input.state,
          code_challenge: input.challenge,
          code_challenge_method: "S256",
          nonce: input.nonce,
        },
        options.authorizationParams,
      );
    },
    async finish(input) {
      const meta = await metadata();
      // RFC 9207: the response names its issuer, which defeats mix-up attacks between providers.
      if (input.iss !== null ? input.iss !== meta.issuer : meta.issParameter) throw new OAuthError("iss_mismatch");
      const tokens = await exchangeCode(
        meta.tokenEndpoint,
        { clientId: options.clientId, clientSecret: options.clientSecret, auth: meta.tokenAuth },
        input,
      );
      if (tokens.idToken === null) throw new OAuthError("id_token_missing");
      const claims = await verifyIdToken(tokens.idToken, meta.jwks, {
        issuers: [meta.issuer, ...(extras.issuerAliases ?? [])],
        clientId: options.clientId,
        nonce: input.nonce,
        now: input.now,
      });
      extras.checkClaims?.(claims);
      let raw: JsonObject = claims;
      if (meta.userinfoEndpoint && options.userinfo !== false) {
        const info = await fetchJson(
          meta.userinfoEndpoint,
          { headers: { accept: "application/json", authorization: `Bearer ${tokens.accessToken}` } },
          "userinfo_failed",
        );
        // The userinfo response may be about someone else if the token was swapped (OpenID Connect Core 5.3.2).
        if (info.sub !== claims.sub) throw new OAuthError("userinfo_subject");
        raw = { ...info, ...claims }; // The signed claims win over unsigned ones.
      }
      const profile: OAuthProfile = {
        // verifyIdToken checked that `sub` is a non-empty string.
        id: String(claims.sub),
        email: stringField(raw, "email"),
        emailVerified: raw.email_verified === true,
        name: stringField(raw, "name"),
        avatarUrl: stringField(raw, "picture"),
        raw,
      };
      return { profile, tokens };
    },
  };
}

/**
 * Sign in with any OpenID Connect provider (Keycloak, Auth0, Okta, Microsoft Entra ID, Authentik and others).
 * Its endpoints come from `<issuer>/.well-known/openid-configuration`, read on first use. The ID token is
 * verified (signature, issuer, audience, expiry and nonce) before `onSignIn` runs.
 *
 * @example
 * ```ts
 * oidc({ id: "company", issuer: "https://login.example.com/realms/main", clientId, clientSecret });
 * ```
 */
export function oidc(options: OidcOptions): OAuthProvider {
  return oidcProvider(options, "oidc()");
}

/**
 * Options of {@link google}.
 *
 * @example
 * ```ts
 * const options: GoogleOptions = { clientId, clientSecret, hostedDomain: "example.com" };
 * ```
 */
export interface GoogleOptions extends ClientOptions {
  /** Only accept accounts of this Google Workspace domain: checked in the ID token's `hd` claim, not just asked for. */
  readonly hostedDomain?: string;
  /** For tests only: another issuer that behaves like Google. Defaults to `https://accounts.google.com`. */
  readonly issuer?: string;
}

/**
 * Sign in with Google, through OpenID Connect. The redirect URI to register in the Google Cloud console is
 * `<redirectBase>/auth/google/callback`. The default scopes give the name, picture and email address with
 * `emailVerified`.
 *
 * @example
 * ```ts
 * google({ clientId: Bun.env.GOOGLE_CLIENT_ID!, clientSecret: Bun.env.GOOGLE_CLIENT_SECRET! });
 * ```
 */
export function google(options: GoogleOptions): OAuthProvider {
  const { hostedDomain, issuer = "https://accounts.google.com", ...rest } = options;
  return oidcProvider(
    {
      ...rest,
      id: "google",
      issuer,
      ...(hostedDomain === undefined ? {} : { authorizationParams: { ...rest.authorizationParams, hd: hostedDomain } }),
    },
    "google()",
    {
      issuerAliases: issuer === "https://accounts.google.com" ? ["accounts.google.com"] : [],
      ...(hostedDomain === undefined
        ? {}
        : {
            checkClaims: (claims: JsonObject) => {
              // `hd` in the request only preselects the account; the claim is what proves the domain.
              if (claims.hd !== hostedDomain) throw new OAuthError("hosted_domain");
            },
          }),
    },
  );
}
