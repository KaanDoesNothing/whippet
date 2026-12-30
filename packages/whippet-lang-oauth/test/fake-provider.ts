/**
 * A fake OAuth 2.0 / OpenID Connect provider served by Bun.serve in this process. It checks what a real provider
 * checks (client credentials, exact redirect URI, PKCE S256, single-use codes) and signs ID tokens with a key it
 * generates, so the tests exercise the real network path, discovery, JWKS and signature checks.
 */

export const CLIENT_ID = "test-client";
export const CLIENT_SECRET = "test-secret with spaces & symbols";
export const REDIRECT_BASE = "http://localhost:3000";

type Json = Record<string, unknown>;

interface Grant {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly challenge: string;
  readonly nonce: string | null;
  used: boolean;
}

/**
 * Options of the fake.
 */
export interface FakeOptions {
  /** `"basic"` or `"post"` client authentication at the token endpoint, as advertised in discovery. */
  readonly tokenAuth?: "basic" | "post";
  /** Advertise RFC 9207 `iss` in authorization responses. */
  readonly issParameter?: boolean;
  /** The signing algorithm of ID tokens. */
  readonly alg?: "RS256" | "ES256" | "PS256" | "EdDSA";
}

const b64 = (data: ArrayBuffer | Uint8Array | string) =>
  Buffer.from(typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data)).toString("base64url");

const sha256 = async (text: string) => b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

const KEY_PARAMS = {
  RS256: {
    generate: {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    sign: { name: "RSASSA-PKCS1-v1_5" },
  },
  PS256: {
    generate: { name: "RSA-PSS", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    sign: { name: "RSA-PSS", saltLength: 32 },
  },
  ES256: { generate: { name: "ECDSA", namedCurve: "P-256" }, sign: { name: "ECDSA", hash: "SHA-256" } },
  EdDSA: { generate: { name: "Ed25519" }, sign: { name: "Ed25519" } },
} as const;

/** A signing key and its public JWK. */
export async function signingKey(alg: NonNullable<FakeOptions["alg"]>, kid: string) {
  const params = KEY_PARAMS[alg];
  // generateKey returns a key pair for every asymmetric algorithm above.
  const pair = (await crypto.subtle.generateKey(params.generate, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid, alg, use: "sig" };
  const sign = async (header: Json, claims: Json) => {
    const input = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(claims))}`;
    const signature = await crypto.subtle.sign(params.sign, pair.privateKey, new TextEncoder().encode(input));
    return `${input}.${b64(signature)}`;
  };
  return { jwk, sign, alg, kid };
}

/** Starts a fake provider. `stop()` it after the tests. */
export async function fakeProvider(options: FakeOptions = {}) {
  const alg = options.alg ?? "RS256";
  let key = await signingKey(alg, "key-1");
  const grants = new Map<string, Grant>();
  const accessTokens = new Map<string, string>(); // token -> subject
  const requests: { path: string; body: string; headers: Record<string, string> }[] = [];
  /** Changes the next ID token's claims or header, for tampering tests. */
  let tamper: ((claims: Json, header: Json) => void) | null = null;
  let userinfoSub: string | null = null;
  let emails: unknown = [
    { email: "secondary@example.com", primary: false, verified: true, visibility: null },
    { email: "octo@example.com", primary: true, verified: true, visibility: "public" },
  ];
  let tokenTypeOverride: string | null = null;

  const server = Bun.serve({
    port: 0,
    hostname: "localhost",
    async fetch(request: Request): Promise<Response> {
      const url = new URL(request.url);
      const body = request.method === "POST" ? await request.text() : "";
      requests.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) });
      const issuer: string = origin();
      switch (url.pathname) {
        case "/.well-known/openid-configuration":
          return Response.json({
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            userinfo_endpoint: `${issuer}/userinfo`,
            jwks_uri: `${issuer}/jwks`,
            code_challenge_methods_supported: ["S256"],
            token_endpoint_auth_methods_supported: [
              options.tokenAuth === "post" ? "client_secret_post" : "client_secret_basic",
            ],
            ...(options.issParameter ? { authorization_response_iss_parameter_supported: true } : {}),
          });
        case "/jwks":
          return Response.json({ keys: [key.jwk] });
        case "/token":
        case "/login/oauth/access_token":
          return token(request, new URLSearchParams(body), url.pathname === "/token");
        case "/userinfo":
        case "/api/user": {
          const subject = accessTokens.get(request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
          if (subject === undefined) return Response.json({ message: "Bad credentials" }, { status: 401 });
          if (url.pathname === "/api/user") {
            return Response.json({ id: 583231, login: "octocat", name: null, avatar_url: "https://example.com/a.png" });
          }
          return Response.json({
            sub: userinfoSub ?? subject,
            name: "Ada Lovelace",
            picture: "https://example.com/p.png",
          });
        }
        case "/api/user/emails":
          if (emails === 404) return Response.json({ message: "Not Found" }, { status: 404 });
          return Response.json(emails);
        default:
          return new Response("Not found", { status: 404 });
      }
    },
  });
  const origin = (): string => `http://localhost:${String(server.port)}`;

  async function token(request: Request, form: URLSearchParams, oidc: boolean): Promise<Response> {
    const error = (code: string) => Response.json({ error: code }, { status: oidc ? 400 : 200 });
    let clientId = form.get("client_id");
    let secret = form.get("client_secret");
    const basic = request.headers.get("authorization");
    if (basic?.startsWith("Basic ")) {
      const [id = "", pass = ""] = Buffer.from(basic.slice(6), "base64").toString().split(":");
      clientId = decodeURIComponent(id.replaceAll("+", " "));
      secret = decodeURIComponent(pass.replaceAll("+", " "));
    }
    if (clientId !== CLIENT_ID || secret !== CLIENT_SECRET) return error("invalid_client");
    if (form.get("grant_type") !== "authorization_code") return error("unsupported_grant_type");
    const grant = grants.get(form.get("code") ?? "");
    if (!grant || grant.used) return error("invalid_grant");
    grant.used = true;
    if (grant.redirectUri !== form.get("redirect_uri")) return error("invalid_grant");
    if ((await sha256(form.get("code_verifier") ?? "")) !== grant.challenge) return error("invalid_grant");
    const accessToken = crypto.randomUUID();
    accessTokens.set(accessToken, "user-42");
    const response: Json = { access_token: accessToken, token_type: tokenTypeOverride ?? "Bearer", expires_in: 3600 };
    if (oidc) {
      const now = Math.floor(Date.now() / 1000);
      const claims: Json = {
        iss: origin(),
        sub: "user-42",
        aud: CLIENT_ID,
        exp: now + 300,
        iat: now,
        nonce: grant.nonce,
        email: "ada@example.com",
        email_verified: true,
      };
      const header: Json = { alg: key.alg, kid: key.kid, typ: "JWT" };
      tamper?.(claims, header);
      tamper = null;
      response.id_token = await key.sign(header, claims);
    }
    return Response.json(response);
  }

  return {
    get issuer() {
      return origin();
    },
    requests,
    /**
     * What the provider does when the browser arrives at the authorization URL and the user agrees: checks the
     * request and returns the code it would put in the redirect.
     */
    async approve(location: URL): Promise<string> {
      const q = location.searchParams;
      if (q.get("response_type") !== "code") throw new Error("fake: response_type");
      if (q.get("client_id") !== CLIENT_ID) throw new Error("fake: client_id");
      if (q.get("code_challenge_method") !== "S256") throw new Error("fake: code_challenge_method");
      const challenge = q.get("code_challenge") ?? "";
      if (!/^[\w-]{43}$/.test(challenge)) throw new Error("fake: code_challenge");
      if ((q.get("state") ?? "").length < 32) throw new Error("fake: state");
      const code = crypto.randomUUID();
      grants.set(code, {
        clientId: CLIENT_ID,
        redirectUri: q.get("redirect_uri") ?? "",
        challenge,
        nonce: q.get("nonce"),
        used: false,
      });
      return Promise.resolve(code);
    },
    tamperNextIdToken(change: (claims: Json, header: Json) => void) {
      tamper = change;
    },
    /** Signs the next ID tokens with a new key, published in the JWKS under a new kid. */
    async rotateKey(kid: string) {
      key = await signingKey(alg, kid);
    },
    /** Signs with `other` but keeps publishing the current key. */
    useKey(other: Awaited<ReturnType<typeof signingKey>>) {
      key = { ...other, kid: key.kid, jwk: key.jwk };
    },
    setUserinfoSub(sub: string | null) {
      userinfoSub = sub;
    },
    setEmails(value: unknown) {
      emails = value;
    },
    setTokenType(value: string | null) {
      tokenTypeOverride = value;
    },
    stop: () => server.stop(true),
  };
}
