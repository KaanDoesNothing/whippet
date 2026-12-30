/**
 * OpenID Connect ID token validation with WebCrypto (decision 0242): the JWS signature against the issuer's JWKS,
 * then `iss`, `aud`, `azp`, `exp`, `iat`, `nbf` and `nonce` (OpenID Connect Core 1.0, section 3.1.3.7).
 * No JOSE library: only compact JWS with the asymmetric algorithms below is accepted, never `none` or HMAC.
 */
import { fetchJson, OAuthError, type JsonObject } from "./http";

/** Clock difference tolerated between this server and the provider. */
const SKEW_SECONDS = 60;
/** An unknown `kid` refetches the JWKS (the provider rotated keys), at most this often. */
const REFETCH_AFTER_MS = 60_000;
/** Keys are refetched after this long even when every `kid` is known, so removed keys stop verifying. */
const MAX_AGE_MS = 3_600_000;

/** The JWK members of a public key; everything else (private parts, `key_ops`, `ext`) is dropped. */
const PUBLIC_MEMBERS = new Set(["kty", "n", "e", "crv", "x", "y"]);

type ImportAlgorithm = RsaHashedImportParams | EcKeyImportParams | Algorithm;
type VerifyAlgorithm = AlgorithmIdentifier | RsaPssParams | EcdsaParams;

/** The JWS algorithms accepted for ID tokens, with their WebCrypto parameters and JWK key type. */
const ALGORITHMS: Readonly<
  Record<string, { kty: string; crv?: string; import: ImportAlgorithm; verify: VerifyAlgorithm }>
> = {
  RS256: { kty: "RSA", import: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, verify: "RSASSA-PKCS1-v1_5" },
  RS384: { kty: "RSA", import: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-384" }, verify: "RSASSA-PKCS1-v1_5" },
  RS512: { kty: "RSA", import: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" }, verify: "RSASSA-PKCS1-v1_5" },
  PS256: { kty: "RSA", import: { name: "RSA-PSS", hash: "SHA-256" }, verify: { name: "RSA-PSS", saltLength: 32 } },
  PS384: { kty: "RSA", import: { name: "RSA-PSS", hash: "SHA-384" }, verify: { name: "RSA-PSS", saltLength: 48 } },
  PS512: { kty: "RSA", import: { name: "RSA-PSS", hash: "SHA-512" }, verify: { name: "RSA-PSS", saltLength: 64 } },
  ES256: {
    kty: "EC",
    crv: "P-256",
    import: { name: "ECDSA", namedCurve: "P-256" },
    verify: { name: "ECDSA", hash: "SHA-256" },
  },
  ES384: {
    kty: "EC",
    crv: "P-384",
    import: { name: "ECDSA", namedCurve: "P-384" },
    verify: { name: "ECDSA", hash: "SHA-384" },
  },
  EdDSA: { kty: "OKP", crv: "Ed25519", import: { name: "Ed25519" }, verify: "Ed25519" },
};

/**
 * Fetches and caches an issuer's signing keys. `find` refetches once when a `kid` is unknown (key rotation), but
 * at most once a minute, so tokens with made-up `kid`s cannot make the server hammer the provider.
 *
 * @example
 * ```ts
 * const jwks = jwksCache(new URL("https://www.googleapis.com/oauth2/v3/certs"));
 * const keys = await jwks.find("abc123", Date.now());
 * ```
 */
export function jwksCache(url: URL): { find(kid: string | null, now: number): Promise<readonly JsonObject[]> } {
  let keys: readonly JsonObject[] = [];
  let fetchedAt = -Infinity;

  const refresh = async (now: number) => {
    fetchedAt = now;
    const body = await fetchJson(url, { headers: { accept: "application/json" } }, "jwks_failed");
    const list: unknown = body.keys;
    keys = Array.isArray(list)
      ? // Each entry is checked to be a non-array object.
        list.filter((key): key is JsonObject => typeof key === "object" && key !== null && !Array.isArray(key))
      : [];
  };
  const matching = (kid: string | null) => keys.filter((key) => kid === null || key.kid === kid);

  return {
    async find(kid, now) {
      if (now - fetchedAt > MAX_AGE_MS) await refresh(now);
      else if (matching(kid).length === 0 && now - fetchedAt > REFETCH_AFTER_MS) await refresh(now);
      return matching(kid);
    },
  };
}

/**
 * What an ID token must match.
 *
 * @example
 * ```ts
 * const expected: Expected = { issuers: ["https://accounts.google.com"], clientId, nonce, now: Date.now() };
 * ```
 */
export interface Expected {
  /** Accepted `iss` values, compared exactly. */
  readonly issuers: readonly string[];
  readonly clientId: string;
  readonly nonce: string;
  readonly now: number;
}

function decodePart(part: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    throw new OAuthError("id_token_malformed");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new OAuthError("id_token_malformed");
  // Checked to be a non-array object above.
  return value as JsonObject;
}

async function verifySignature(
  jwks: ReturnType<typeof jwksCache>,
  header: JsonObject,
  signed: string,
  signature: Uint8Array<ArrayBuffer>,
  now: number,
): Promise<void> {
  const alg = typeof header.alg === "string" ? header.alg : "";
  const algorithm = Object.hasOwn(ALGORITHMS, alg) ? ALGORITHMS[alg] : undefined;
  // `none`, HMAC (the client secret as key) and anything unknown are refused before any key is looked at.
  if (!algorithm) throw new OAuthError("id_token_algorithm");
  // A critical extension this code does not understand must be refused (RFC 7515 section 4.1.11).
  if ("crit" in header) throw new OAuthError("id_token_malformed");
  const kid = typeof header.kid === "string" ? header.kid : null;
  const candidates = (await jwks.find(kid, now)).filter(
    (key) =>
      key.kty === algorithm.kty &&
      (algorithm.crv === undefined || key.crv === algorithm.crv) &&
      (key.use === undefined || key.use === "sig") &&
      (key.alg === undefined || key.alg === alg),
  );
  const data = new TextEncoder().encode(signed);
  for (const jwk of candidates) {
    let key: CryptoKey;
    try {
      // Only the public members are passed on, so a JWKS that leaks `d` still yields a verify-only key.
      const members = Object.entries(jwk).filter(([name]) => PUBLIC_MEMBERS.has(name));
      // The members are copied from the provider's JWK; importKey checks their values.
      const publicJwk = Object.fromEntries(members) as JsonWebKey;
      key = await crypto.subtle.importKey("jwk", publicJwk, algorithm.import, false, ["verify"]);
    } catch {
      continue;
    }
    if (await crypto.subtle.verify(algorithm.verify, key, signature, data)) return;
  }
  throw new OAuthError("id_token_signature");
}

const audienceOf = (aud: unknown): readonly unknown[] => (Array.isArray(aud) ? aud : [aud]);

/**
 * Verifies an ID token and returns its claims. Throws {@link OAuthError} naming the first check that failed.
 *
 * @example
 * ```ts
 * const claims = await verifyIdToken(tokens.idToken, jwks, { issuers: [issuer], clientId, nonce, now: Date.now() });
 * claims.sub; // the user's stable id at this issuer
 * ```
 */
export async function verifyIdToken(
  token: string,
  jwks: ReturnType<typeof jwksCache>,
  expected: Expected,
): Promise<JsonObject> {
  const parts = token.split(".");
  const [headerPart, payloadPart, signaturePart] = parts;
  if (parts.length !== 3 || !headerPart || !payloadPart || !signaturePart || !/^[\w-]+$/.test(signaturePart)) {
    throw new OAuthError("id_token_malformed");
  }
  const header = decodePart(headerPart);
  const signature = new Uint8Array(Buffer.from(signaturePart, "base64url"));
  await verifySignature(jwks, header, `${headerPart}.${payloadPart}`, signature, expected.now);

  const claims = decodePart(payloadPart);
  const now = expected.now / 1000;
  if (typeof claims.iss !== "string" || !expected.issuers.includes(claims.iss)) throw new OAuthError("id_token_issuer");
  const audience = audienceOf(claims.aud);
  if (!audience.includes(expected.clientId)) throw new OAuthError("id_token_audience");
  // With several audiences, the token must say it was issued to this client (OpenID Connect Core 3.1.3.7, 4 and 5).
  if ((audience.length > 1 || "azp" in claims) && claims.azp !== expected.clientId) {
    throw new OAuthError("id_token_audience");
  }
  if (typeof claims.exp !== "number" || claims.exp + SKEW_SECONDS <= now) throw new OAuthError("id_token_expired");
  if (typeof claims.iat !== "number" || claims.iat - SKEW_SECONDS > now) throw new OAuthError("id_token_issued_at");
  if ("nbf" in claims && (typeof claims.nbf !== "number" || claims.nbf - SKEW_SECONDS > now)) {
    throw new OAuthError("id_token_not_yet_valid");
  }
  if (claims.nonce !== expected.nonce) throw new OAuthError("id_token_nonce");
  if (typeof claims.sub !== "string" || claims.sub === "") throw new OAuthError("id_token_subject");
  return claims;
}
