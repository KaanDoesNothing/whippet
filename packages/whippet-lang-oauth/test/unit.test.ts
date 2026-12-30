/**
 * The pieces on their own: options, the sign-in cookie, PKCE, discovery and ID token verification.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { discover } from "../src/discovery";
import { fetchJson, OAuthError, secureUrl } from "../src/http";
import { jwksCache, verifyIdToken } from "../src/jwt";
import { github, google, oauth, oidc } from "../src/index";
import {
  checkSecret,
  openPending,
  pkceChallenge,
  randomToken,
  sealPending,
  stateKeys,
  type PendingSignIn,
} from "../src/state";
import { exchangeCode } from "../src/token";
import { CLIENT_ID, signingKey } from "./fake-provider";

const SECRET = "s".repeat(32);
const client = { clientId: "id", clientSecret: "secret" };

describe("options", () => {
  const base = {
    secret: SECRET,
    redirectBase: "https://example.com",
    providers: [github(client)],
    onSignIn: () => undefined,
  };

  test("redirectBase must be an https origin (http only on localhost)", () => {
    expect(() => oauth({ ...base, redirectBase: "http://example.com" })).toThrow("must use https:");
    expect(() => oauth({ ...base, redirectBase: "https://example.com/app" })).toThrow("must be an origin");
    expect(() => oauth({ ...base, redirectBase: "https://example.com/?a=1" })).toThrow("must be an origin");
    expect(() => oauth({ ...base, redirectBase: "example.com" })).toThrow("not an absolute URL");
    expect(() => oauth({ ...base, redirectBase: "https://u:p@example.com" })).toThrow("credentials");
    expect(() => oauth({ ...base, redirectBase: "http://127.0.0.1:3000" })).not.toThrow();
  });

  test("secret, providers, prefix and paths are checked at startup", () => {
    expect(() => oauth({ ...base, secret: "short" })).toThrow("at least 32 bytes");
    expect(() => oauth({ ...base, secret: [] })).toThrow("at least one key");
    expect(() => oauth({ ...base, providers: [] })).toThrow("at least one provider");
    expect(() => oauth({ ...base, providers: [github(client), github(client)] })).toThrow(
      'two providers have the id "github"',
    );
    expect(() => oauth({ ...base, prefix: "auth" })).toThrow("local path");
    expect(() => oauth({ ...base, prefix: "/" })).toThrow("such as");
    expect(() => oauth({ ...base, redirectTo: "//evil.example" })).toThrow("local path");
    expect(() => oauth({ ...base, errorPath: "https://evil.example" })).toThrow("local path");
  });

  test("providers check their options", () => {
    expect(() => github({ ...client, clientId: "" })).toThrow("clientId is empty");
    expect(() => github({ ...client, clientSecret: "" })).toThrow("clientSecret is empty");
    expect(() => github({ ...client, authorizationParams: { state: "fixed" } })).toThrow('cannot set "state"');
    expect(() => github({ ...client, baseUrl: "http://github.example.com" })).toThrow("must use https:");
    expect(() => oidc({ ...client, id: "Bad Id", issuer: "https://x.example" })).toThrow("lower-case");
    expect(() => oidc({ ...client, id: "x", issuer: "http://x.example" })).toThrow("must use https:");
    expect(() => oidc({ ...client, id: "x", issuer: "https://x.example", scopes: ["email"] })).toThrow('"openid"');
    expect(google(client).id).toBe("google");
  });

  test("extra authorization parameters are added, but never replace the plugin's", async () => {
    const provider = github({ ...client, authorizationParams: { prompt: "select_account", allow_signup: "false" } });
    const url = await provider.authorizationUrl({
      redirectUri: "https://e.example/cb",
      state: "s",
      challenge: "c",
      nonce: "n",
    });
    expect(url.href).toBe(
      "https://github.com/login/oauth/authorize?prompt=select_account&allow_signup=false&response_type=code" +
        "&client_id=id&redirect_uri=https%3A%2F%2Fe.example%2Fcb&scope=read%3Auser+user%3Aemail&state=s" +
        "&code_challenge=c&code_challenge_method=S256",
    );
  });
});

describe("sign-in cookie", () => {
  const pending: PendingSignIn = {
    provider: "github",
    state: randomToken(32),
    verifier: randomToken(32),
    nonce: randomToken(32),
    returnTo: "/",
    expiresAt: Date.now() + 60_000,
  };

  test("round-trips, and old keys still open values after rotation", async () => {
    const oldKeys = await stateKeys(checkSecret("o".repeat(32)));
    const value = await sealPending(oldKeys, pending);
    expect(value).toMatch(/^v1\.[\w-]+$/);
    expect(await openPending(oldKeys, value, Date.now())).toEqual(pending);
    const rotated = await stateKeys(checkSecret(["n".repeat(32), "o".repeat(32)]));
    expect(await openPending(rotated, value, Date.now())).toEqual(pending);
    const newOnly = await stateKeys(checkSecret("n".repeat(32)));
    expect(await openPending(newOnly, value, Date.now())).toBeNull();
  });

  test("expired, malformed or foreign values open to null", async () => {
    const keys = await stateKeys(checkSecret(SECRET));
    const value = await sealPending(keys, pending);
    expect(await openPending(keys, value, pending.expiresAt)).toBeNull();
    expect(await openPending(keys, "v2.abc", Date.now())).toBeNull();
    expect(await openPending(keys, "v1.a b", Date.now())).toBeNull();
    expect(await openPending(keys, "v1.AAAA", Date.now())).toBeNull();
    // Valid encryption of something that is not a pending sign-in.
    const iv = new Uint8Array(12);
    const aad = new TextEncoder().encode("whippet-lang-oauth state cookie v1");
    const raw = await crypto.subtle.importKey("raw", new Uint8Array(32), "AES-GCM", false, ["encrypt", "decrypt"]);
    const sealed = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: aad },
        raw,
        new TextEncoder().encode('{"a":1}'),
      ),
    );
    const foreign = `v1.${Buffer.concat([iv, sealed]).toString("base64url")}`;
    expect(await openPending([raw], foreign, Date.now())).toBeNull();
    const notJson = new Uint8Array(
      await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, raw, new TextEncoder().encode("{")),
    );
    expect(await openPending([raw], `v1.${Buffer.concat([iv, notJson]).toString("base64url")}`, Date.now())).toBeNull();
  });

  test("PKCE S256 matches RFC 7636 appendix B", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
    expect(randomToken(32)).toMatch(/^[\w-]{43}$/);
  });
});

/** A small server for discovery and JWKS documents. */
const documents = new Map<string, unknown>();
const server = Bun.serve({
  port: 0,
  hostname: "localhost",
  fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/broken") return new Response("not json", { status: 500 });
    if (path === "/array") return Response.json([1]);
    if (!documents.has(path)) return new Response("Not found", { status: 404 });
    return Response.json(documents.get(path));
  },
});
afterAll(() => server.stop(true));
const origin = `http://localhost:${String(server.port)}`;

describe("discovery", () => {
  const metadata = (issuer: string, extra: Record<string, unknown> = {}) => ({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    ...extra,
  });

  test("reads the endpoints; client_secret_basic is the default", async () => {
    documents.set("/a/.well-known/openid-configuration", metadata(`${origin}/a`));
    const found = await discover(`${origin}/a`);
    expect(found.tokenEndpoint.href).toBe(`${origin}/a/token`);
    expect(found.userinfoEndpoint).toBeNull();
    expect(found.tokenAuth).toBe("basic");
    expect(found.issParameter).toBe(false);
  });

  test("refuses a different issuer, no S256, no usable client auth, insecure endpoints", async () => {
    documents.set("/b/.well-known/openid-configuration", metadata("https://evil.example"));
    await expect(discover(`${origin}/b`)).rejects.toThrow("issuer_mismatch");
    documents.set(
      "/c/.well-known/openid-configuration",
      metadata(`${origin}/c`, { code_challenge_methods_supported: ["plain"] }),
    );
    await expect(discover(`${origin}/c`)).rejects.toThrow("no_pkce_s256");
    documents.set(
      "/d/.well-known/openid-configuration",
      metadata(`${origin}/d`, { token_endpoint_auth_methods_supported: ["private_key_jwt"] }),
    );
    await expect(discover(`${origin}/d`)).rejects.toThrow("no_client_secret_auth");
    documents.set(
      "/e/.well-known/openid-configuration",
      metadata(`${origin}/e`, { token_endpoint: "http://evil.example/t" }),
    );
    await expect(discover(`${origin}/e`)).rejects.toThrow("insecure_token_endpoint");
    documents.set("/f/.well-known/openid-configuration", { issuer: `${origin}/f` });
    await expect(discover(`${origin}/f`)).rejects.toThrow("no_authorization_endpoint");
    await expect(discover(`${origin}/missing`)).rejects.toThrow("discovery_failed:status_404");
  });

  test("a failed discovery is retried on the next sign-in", async () => {
    const provider = oidc({ ...client, id: "later", issuer: `${origin}/later` });
    const input = { redirectUri: "https://e.example/cb", state: "s", challenge: "c", nonce: "n" };
    await expect(provider.authorizationUrl(input)).rejects.toThrow("status_404");
    documents.set("/later/.well-known/openid-configuration", metadata(`${origin}/later`));
    expect((await provider.authorizationUrl(input)).pathname).toBe("/later/authorize");
  });
});

describe("http", () => {
  test("network errors, non-JSON and non-object bodies become fixed reasons", async () => {
    await expect(fetchJson("http://localhost:1/x", {}, "r")).rejects.toThrow("r:network");
    await expect(fetchJson(`${origin}/broken`, {}, "r")).rejects.toThrow("r:status_500");
    await expect(fetchJson(`${origin}/array`, {}, "r")).rejects.toThrow("r:not_an_object");
    expect(() => secureUrl("ftp://x.example", "w")).toThrow("must use https:");
  });

  test("OAuthError carries the reason", () => {
    const error = new OAuthError("state_mismatch");
    expect(error.reason).toBe("state_mismatch");
    expect(error.message).toBe("whippet-lang-oauth: state_mismatch");
  });

  test("the token endpoint must return a bearer access token", async () => {
    documents.set("/token-empty", {});
    const tokenUrl = new URL(`${origin}/token-empty`);
    // The fake answers GET and POST alike; only the body matters here.
    await expect(
      exchangeCode(
        tokenUrl,
        { ...client, auth: "post" },
        { code: "c", verifier: "v", redirectUri: "https://e.example/cb" },
      ),
    ).rejects.toThrow("no_access_token");
  });
});

describe("ID tokens with other algorithms", () => {
  for (const alg of ["PS256", "EdDSA", "ES256"] as const) {
    test(alg, async () => {
      const key = await signingKey(alg, `k-${alg}`);
      documents.set(`/jwks-${alg}`, { keys: [{ kty: "oct", k: "AAAA", kid: key.kid }, key.jwk] });
      const now = Math.floor(Date.now() / 1000);
      const token = await key.sign(
        { alg, kid: key.kid },
        { iss: "https://issuer.example", aud: CLIENT_ID, sub: "u", exp: now + 60, iat: now, nonce: "n" },
      );
      const jwks = jwksCache(new URL(`${origin}/jwks-${alg}`));
      const expected = { issuers: ["https://issuer.example"], clientId: CLIENT_ID, nonce: "n", now: Date.now() };
      expect((await verifyIdToken(token, jwks, expected)).sub).toBe("u");
      // Without a kid, the one key of the right type is tried.
      const noKid = await key.sign(
        { alg },
        { iss: "https://issuer.example", aud: CLIENT_ID, sub: "u", exp: now + 60, iat: now, nonce: "n" },
      );
      expect((await verifyIdToken(noKid, jwks, expected)).sub).toBe("u");
    });
  }

  test("malformed tokens", async () => {
    const jwks = jwksCache(new URL(`${origin}/jwks-ES256`));
    const expected = { issuers: ["x"], clientId: CLIENT_ID, nonce: "n", now: Date.now() };
    for (const token of ["a.b", "a.b.c.d", "!!.b.c", `${Buffer.from("[1]").toString("base64url")}.b.c`, "a.b.c!"]) {
      await expect(verifyIdToken(token, jwks, expected)).rejects.toThrow("id_token_malformed");
    }
  });
});
