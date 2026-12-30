/**
 * The token request of the authorization code grant (RFC 6749 section 4.1.3, with RFC 7636's `code_verifier`).
 */
import { fetchJson, OAuthError, stringField } from "./http";
import type { OAuthTokens } from "./types";

/**
 * How the client authenticates at the token endpoint: HTTP Basic (`client_secret_basic`, the OAuth default) or
 * the secret in the form body (`client_secret_post`, which GitHub uses).
 *
 * @example
 * ```ts
 * const auth: ClientAuth = "post";
 * ```
 */
export type ClientAuth = "basic" | "post";

/**
 * The client's credentials and how to send them.
 *
 * @example
 * ```ts
 * const client: Client = { clientId: "abc", clientSecret: "xyz", auth: "basic" };
 * ```
 */
export interface Client {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly auth: ClientAuth;
}

/** RFC 6749 section 2.3.1: Basic credentials are form-encoded before base64. */
const formEncode = (value: string) => encodeURIComponent(value).replaceAll("%20", "+");

/**
 * Exchanges an authorization code for tokens. The `redirect_uri` is the exact one sent in the authorization
 * request, and the `code_verifier` proves this server started the sign-in.
 *
 * @example
 * ```ts
 * const tokens = await exchangeCode(new URL("https://oauth2.googleapis.com/token"), client, {
 *   code, verifier, redirectUri: "https://example.com/auth/google/callback",
 * });
 * ```
 */
export async function exchangeCode(
  tokenUrl: URL,
  client: Client,
  grant: { readonly code: string; readonly verifier: string; readonly redirectUri: string },
): Promise<OAuthTokens> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: grant.code,
    redirect_uri: grant.redirectUri,
    code_verifier: grant.verifier,
    client_id: client.clientId,
  });
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/x-www-form-urlencoded",
  };
  if (client.auth === "basic") {
    const credentials = `${formEncode(client.clientId)}:${formEncode(client.clientSecret)}`;
    headers.authorization = `Basic ${Buffer.from(credentials).toString("base64")}`;
  } else {
    body.set("client_secret", client.clientSecret);
  }
  const json = await fetchJson(tokenUrl, { method: "POST", headers, body }, "token_failed");

  const accessToken = stringField(json, "access_token");
  const tokenType = stringField(json, "token_type");
  if (!accessToken) throw new OAuthError("token_failed:no_access_token");
  // Only bearer tokens are supported; a DPoP or MAC token would need proof this code does not send.
  if (tokenType?.toLowerCase() !== "bearer") throw new OAuthError("token_failed:token_type");
  const expiresIn = json.expires_in;
  return {
    accessToken,
    tokenType,
    scope: stringField(json, "scope"),
    expiresIn: typeof expiresIn === "number" && Number.isFinite(expiresIn) ? expiresIn : null,
    refreshToken: stringField(json, "refresh_token"),
    idToken: stringField(json, "id_token"),
  };
}
