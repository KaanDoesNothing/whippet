/**
 * OpenID Connect Discovery 1.0: reads `<issuer>/.well-known/openid-configuration` once and keeps it.
 */
import { fetchJson, OAuthError, secureUrl, stringField, type JsonObject } from "./http";
import { jwksCache } from "./jwt";
import type { ClientAuth } from "./token";

/**
 * The parts of an issuer's metadata a sign-in uses.
 *
 * @example
 * ```ts
 * const metadata = await discover("https://accounts.google.com");
 * metadata.tokenEndpoint.href; // "https://oauth2.googleapis.com/token"
 * ```
 */
export interface Metadata {
  readonly issuer: string;
  readonly authorizationEndpoint: URL;
  readonly tokenEndpoint: URL;
  readonly userinfoEndpoint: URL | null;
  readonly jwks: ReturnType<typeof jwksCache>;
  /** The issuer adds `iss` to authorization responses (RFC 9207), so a response without it is refused. */
  readonly issParameter: boolean;
  readonly tokenAuth: ClientAuth;
}

const endpoint = (json: JsonObject, key: string): URL => {
  const value = stringField(json, key);
  if (value === null) throw new OAuthError(`discovery_failed:no_${key}`);
  try {
    return secureUrl(value, key);
  } catch (error) {
    throw new OAuthError(`discovery_failed:insecure_${key}`, { cause: error });
  }
};

const strings = (value: unknown): readonly string[] | null =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : null;

/**
 * Fetches and checks an issuer's metadata. The `issuer` in the document must equal the configured issuer exactly
 * (Discovery section 4.3), which stops one provider from posing as another.
 *
 * @example
 * ```ts
 * const metadata = await discover("https://login.example.com/realms/main");
 * ```
 */
export async function discover(issuer: string): Promise<Metadata> {
  const url = `${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`;
  const json = await fetchJson(url, { headers: { accept: "application/json" } }, "discovery_failed");
  if (json.issuer !== issuer) throw new OAuthError("discovery_failed:issuer_mismatch");
  const challenges = strings(json.code_challenge_methods_supported);
  if (challenges && !challenges.includes("S256")) throw new OAuthError("discovery_failed:no_pkce_s256");
  // Without the field the default is client_secret_basic (Discovery section 3).
  const methods = strings(json.token_endpoint_auth_methods_supported) ?? ["client_secret_basic"];
  let tokenAuth: ClientAuth;
  if (methods.includes("client_secret_basic")) tokenAuth = "basic";
  else if (methods.includes("client_secret_post")) tokenAuth = "post";
  else throw new OAuthError("discovery_failed:no_client_secret_auth");
  return {
    issuer,
    authorizationEndpoint: endpoint(json, "authorization_endpoint"),
    tokenEndpoint: endpoint(json, "token_endpoint"),
    userinfoEndpoint: json.userinfo_endpoint === undefined ? null : endpoint(json, "userinfo_endpoint"),
    jwks: jwksCache(endpoint(json, "jwks_uri")),
    issParameter: json.authorization_response_iss_parameter_supported === true,
    tokenAuth,
  };
}

/**
 * Discovers once and shares the result; a failed attempt is forgotten, so the next sign-in tries again.
 *
 * @example
 * ```ts
 * const metadata = cachedDiscovery("https://accounts.google.com");
 * await metadata();
 * ```
 */
export function cachedDiscovery(issuer: string): () => Promise<Metadata> {
  let pending: Promise<Metadata> | null = null;
  return () => {
    pending ??= discover(issuer).catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}
