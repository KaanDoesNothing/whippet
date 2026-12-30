/**
 * Full sign-in flows through the Whippet plugin and the oauth plugin, against the fake provider, as a browser
 * would see them: start, the provider's consent, the callback, and the session afterwards.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { redirect, type Context, type Session } from "whippet-lang";
import { whippet } from "whippet-lang/elysia";
import { github, google, oauth, oidc, type OAuthOptions, type SignInEvent, type SignInFailure } from "../src/index";
import { CLIENT_ID, CLIENT_SECRET, fakeProvider, REDIRECT_BASE, signingKey } from "./fake-provider";

const SECRET = "s".repeat(32);
// These tests read no Context field.
const emptyContext = (): Context => Object.create(null) as Context;
// Tests store arbitrary JSON objects; the application's Session interface is empty in this program.
const data = (value: object) => value as Session;

let fake: Awaited<ReturnType<typeof fakeProvider>>;
let fakePost: Awaited<ReturnType<typeof fakeProvider>>;

beforeAll(async () => {
  fake = await fakeProvider({ issParameter: true });
  fakePost = await fakeProvider({ tokenAuth: "post", alg: "ES256" });
});
afterAll(async () => {
  await fake.stop();
  await fakePost.stop();
});

interface Harness {
  readonly app: { handle(request: Request): Promise<Response> };
  readonly events: SignInEvent[];
  readonly failures: SignInFailure[];
}

/** An app with both plugins. `report: false` keeps the default `onError`, which logs. */
function harness(overrides: Partial<OAuthOptions> = {}, report = true): Harness {
  const events: SignInEvent[] = [];
  const failures: SignInFailure[] = [];
  const app = new Elysia()
    .use(whippet({ secret: SECRET, context: emptyContext, production: false, session: {} }))
    .use(
      oauth({
        secret: SECRET,
        redirectBase: REDIRECT_BASE,
        providers: [
          oidc({ id: "fake", issuer: fake.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET }),
          oidc({ id: "fakepost", issuer: fakePost.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET }),
          github({
            clientId: CLIENT_ID,
            clientSecret: CLIENT_SECRET,
            baseUrl: fake.issuer,
            apiUrl: `${fake.issuer}/api`,
          }),
        ],
        onSignIn: async (event) => {
          events.push(event);
          await event.session.set(data({ provider: event.provider, userId: event.profile.id }));
        },
        ...(report ? { onError: (failure: SignInFailure) => void failures.push(failure) } : {}),
        ...overrides,
      }),
    )
    .get("/me", ({ session }) => ({ id: session.id, data: session.data }));
  return { app, events, failures };
}

/** A tiny cookie jar, like a browser's for one site. */
class Browser {
  readonly cookies = new Map<string, string>();
  constructor(readonly app: Harness["app"]) {}

  async get(path: string): Promise<Response> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await this.app.handle(new Request(`${REDIRECT_BASE}${path}`, { headers: { cookie } }));
    for (const line of response.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value === "" || /Max-Age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }

  /** Starts a sign-in and returns the provider URL the browser is sent to. */
  async start(provider: string, query = "", prefix = "/auth"): Promise<URL> {
    const response = await this.get(`${prefix}/${provider}${query}`);
    expect(response.status).toBe(302);
    return new URL(response.headers.get("location") ?? "");
  }
}

/** The callback URL the provider redirects to after consent. */
function callbackPath(location: URL, params: Record<string, string>): string {
  const target = new URL(location.searchParams.get("redirect_uri") ?? "");
  expect(target.origin).toBe(REDIRECT_BASE);
  for (const [name, value] of Object.entries(params)) target.searchParams.set(name, value);
  return target.pathname + target.search;
}

async function signIn(browser: Browser, provider: string, provide: typeof fake, extra: Record<string, string> = {}) {
  const location = await browser.start(provider);
  const code = await provide.approve(location);
  const params: Record<string, string> = { code, state: location.searchParams.get("state") ?? "", ...extra };
  return { location, response: await browser.get(callbackPath(location, params)) };
}

describe("OpenID Connect", () => {
  test("signs in: discovery, PKCE, nonce, token, ID token, userinfo, session", async () => {
    const h = harness();
    const browser = new Browser(h.app);
    const { location, response } = await signIn(browser, "fake", fake, { iss: fake.issuer });

    expect(location.origin).toBe(fake.issuer);
    expect(location.pathname).toBe("/authorize");
    expect(location.searchParams.get("redirect_uri")).toBe(`${REDIRECT_BASE}/auth/fake/callback`);
    expect(location.searchParams.get("scope")).toBe("openid email profile");
    expect(location.searchParams.get("nonce")).toMatch(/^[\w-]{43}$/);

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(h.failures).toEqual([]);
    const [event] = h.events;
    expect(event?.provider).toBe("fake");
    expect(event?.profile).toMatchObject({
      id: "user-42",
      email: "ada@example.com",
      emailVerified: true,
      name: "Ada Lovelace",
      avatarUrl: "https://example.com/p.png",
    });
    expect(event?.tokens.idToken).toBeString();
    expect(event?.tokens.expiresIn).toBe(3600);

    // The sign-in cookie is gone, the session cookie is set.
    expect([...browser.cookies.keys()]).toEqual(["whippet_session"]);
    const me = (await (await browser.get("/me")).json()) as { data: unknown };
    expect(me.data).toEqual({ provider: "fake", userId: "user-42" });
  });

  test("client_secret_basic by default, form-encoded; client_secret_post when that is all the issuer offers", async () => {
    const before = fake.requests.length;
    await signIn(new Browser(harness().app), "fake", fake, { iss: fake.issuer });
    const tokenRequest = fake.requests.slice(before).find((r) => r.path === "/token");
    expect(tokenRequest?.headers.authorization).toStartWith("Basic ");
    expect(tokenRequest?.body).not.toContain("client_secret");
    expect(new URLSearchParams(tokenRequest?.body).get("code_verifier")).toMatch(/^[\w-]{43}$/);

    const h = harness();
    const beforePost = fakePost.requests.length;
    const { response } = await signIn(new Browser(h.app), "fakepost", fakePost);
    expect(response.status).toBe(303);
    const postRequest = fakePost.requests.slice(beforePost).find((r) => r.path === "/token");
    expect(postRequest?.headers.authorization).toBeUndefined();
    expect(new URLSearchParams(postRequest?.body).get("client_secret")).toBe(CLIENT_SECRET);
    // ES256 ID tokens verify too.
    expect(h.events).toHaveLength(1);
  });

  test("returnTo: a local path is kept, anything else falls back to redirectTo", async () => {
    const h = harness({ redirectTo: "/home" });
    const browser = new Browser(h.app);
    for (const [query, expected] of [
      ["?returnTo=%2Faccount%3Ftab%3D1", "/account?tab=1"],
      ["?returnTo=https%3A%2F%2Fevil.example", "/home"],
      ["?returnTo=%2F%2Fevil.example", "/home"],
      ["?returnTo=%2F%5Cevil.example", "/home"],
    ] as const) {
      const location = await browser.start("fake", query);
      const code = await fake.approve(location);
      const response = await browser.get(
        callbackPath(location, { code, state: location.searchParams.get("state") ?? "", iss: fake.issuer }),
      );
      expect(response.headers.get("location")).toBe(expected);
    }
  });

  test("onSignIn may return a path or throw redirect()", async () => {
    const returned = harness({ onSignIn: () => "/welcome" });
    expect(
      (await signIn(new Browser(returned.app), "fake", fake, { iss: fake.issuer })).response.headers.get("location"),
    ).toBe("/welcome");
    const thrown = harness({
      onSignIn: () => {
        throw redirect("/denied");
      },
    });
    const { response } = await signIn(new Browser(thrown.app), "fake", fake, { iss: fake.issuer });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/denied");
  });

  test("session fixation: sign-in replaces an existing session id", async () => {
    const h = harness();
    const browser = new Browser(h.app);
    await signIn(browser, "fake", fake, { iss: fake.issuer });
    const first = ((await (await browser.get("/me")).json()) as { id: string }).id;
    await signIn(browser, "fake", fake, { iss: fake.issuer });
    const second = ((await (await browser.get("/me")).json()) as { id: string }).id;
    expect(first).toBeString();
    expect(second).not.toBe(first);
  });

  test("rotated signing keys are picked up from the JWKS", async () => {
    const h = harness();
    await signIn(new Browser(h.app), "fake", fake, { iss: fake.issuer });
    await fake.rotateKey("key-2");
    // The cache refetches at most once a minute; move the clock past that.
    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      const { response } = await signIn(new Browser(h.app), "fake", fake, { iss: fake.issuer });
      expect(h.failures.map((f) => f.reason)).toEqual([]);
      expect(response.status).toBe(303);
    } finally {
      Date.now = realNow;
    }
  });
});

describe("GitHub", () => {
  test("signs in with PKCE; the verified primary address is used", async () => {
    const h = harness();
    const browser = new Browser(h.app);
    const { location, response } = await signIn(browser, "github", fake);
    expect(location.pathname).toBe("/login/oauth/authorize");
    expect(location.searchParams.get("scope")).toBe("read:user user:email");
    expect(location.searchParams.has("nonce")).toBe(false);
    expect(response.status).toBe(303);
    expect(h.events[0]?.profile).toMatchObject({
      id: "583231",
      email: "octo@example.com",
      emailVerified: true,
      name: "octocat",
    });
    const userRequest = fake.requests.findLast((r) => r.path === "/api/user");
    expect(userRequest?.headers["x-github-api-version"]).toBe("2026-03-10");
    expect(userRequest?.headers["user-agent"]).toBe("whippet-lang-oauth");
  });

  test("no address when the primary one is unverified or the scope is missing", async () => {
    fake.setEmails([{ email: "octo@example.com", primary: true, verified: false }]);
    const h = harness();
    await signIn(new Browser(h.app), "github", fake);
    expect(h.events[0]?.profile).toMatchObject({ email: null, emailVerified: false });
    fake.setEmails(404);
    await signIn(new Browser(h.app), "github", fake);
    expect(h.events[1]?.profile).toMatchObject({ email: null, emailVerified: false });
    fake.setEmails([{ email: "octo@example.com", primary: true, verified: true }]);
  });

  test("an `iss` parameter is refused: GitHub never sends one", async () => {
    const h = harness();
    const { response } = await signIn(new Browser(h.app), "github", fake, { iss: fake.issuer });
    expect(response.status).toBe(400);
    expect(h.failures[0]?.reason).toBe("iss_unexpected");
  });
});

describe("routes", () => {
  test("unknown providers are 404", async () => {
    const browser = new Browser(harness().app);
    expect((await browser.get("/auth/nope")).status).toBe(404);
    expect((await browser.get("/auth/nope/callback")).status).toBe(404);
  });

  test("the sign-in cookie: HttpOnly, SameSite=Lax, 10 minutes; __Host- and Secure over https", async () => {
    const plain = await harness().app.handle(new Request(`${REDIRECT_BASE}/auth/github`));
    expect(plain.headers.getSetCookie()[0]).toMatch(
      /^whippet_oauth=v1\.[\w-]+; Max-Age=600; Path=\/; HttpOnly; SameSite=Lax$/,
    );
    const secure = await harness({ redirectBase: "https://example.com" }).app.handle(
      new Request("https://example.com/auth/github"),
    );
    expect(secure.headers.getSetCookie()[0]).toMatch(
      /^__Host-whippet_oauth=v1\.[\w-]+; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
    const location = new URL(secure.headers.get("location") ?? "");
    expect(location.searchParams.get("redirect_uri")).toBe("https://example.com/auth/github/callback");
  });

  test("a custom prefix and errorPath", async () => {
    const h = harness({ prefix: "/login/with", errorPath: "/login?from=oauth" });
    const browser = new Browser(h.app);
    const location = await browser.start("github", "", "/login/with");
    expect(location.searchParams.get("redirect_uri")).toBe(`${REDIRECT_BASE}/login/with/github/callback`);
    const response = await browser.get("/login/with/github/callback?code=x&state=y");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/login?from=oauth&error=${h.failures[0]?.id ?? ""}`);
  });

  test("works under the Whippet plugin only; a missing session is a failure, not a crash", async () => {
    const failures: SignInFailure[] = [];
    const app = new Elysia().use(
      oauth({
        secret: SECRET,
        redirectBase: REDIRECT_BASE,
        providers: [
          github({
            clientId: CLIENT_ID,
            clientSecret: CLIENT_SECRET,
            baseUrl: fake.issuer,
            apiUrl: `${fake.issuer}/api`,
          }),
        ],
        onSignIn: () => undefined,
        onError: (failure) => failures.push(failure),
      }),
    );
    const { response } = await signIn(new Browser(app), "github", fake);
    expect(response.status).toBe(400);
    expect(failures[0]?.reason).toBe("no_session");
    expect(String(failures[0]?.cause)).toContain("whippet({ session");
  });

  test("google() is OpenID Connect at accounts.google.com, with the hosted domain asked for and checked", async () => {
    const provider = google({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      issuer: fake.issuer,
      hostedDomain: "example.com",
    });
    expect(provider.id).toBe("google");
    const h = harness({ providers: [provider] });
    const browser = new Browser(h.app);
    const location = await browser.start("google");
    expect(location.searchParams.get("hd")).toBe("example.com");
    const code = await fake.approve(location);
    fake.tamperNextIdToken((claims) => {
      claims.hd = "other.example";
    });
    const response = await browser.get(
      callbackPath(location, { code, state: location.searchParams.get("state") ?? "", iss: fake.issuer }),
    );
    expect(response.status).toBe(400);
    expect(h.failures[0]?.reason).toBe("hosted_domain");

    fake.tamperNextIdToken((claims) => {
      claims.hd = "example.com";
    });
    expect((await signIn(browser, "google", fake, { iss: fake.issuer })).response.status).toBe(303);
    // No `hd` claim at all (a personal account): refused too.
    expect((await signIn(browser, "google", fake, { iss: fake.issuer })).response.status).toBe(400);
    expect(h.failures.map((f) => f.reason)).toEqual(["hosted_domain", "hosted_domain"]);
  });
});

/** Runs a sign-in whose callback is changed by `change`, and returns the failure reason. */
async function failure(
  change: (input: { location: URL; params: Record<string, string>; browser: Browser }) => void | Promise<void>,
  provider = "fake",
): Promise<string | undefined> {
  const h = harness();
  const browser = new Browser(h.app);
  const location = await browser.start(provider);
  const code = await fake.approve(location);
  const params: Record<string, string> = { code, state: location.searchParams.get("state") ?? "", iss: fake.issuer };
  await change({ location, params, browser });
  const response = await browser.get(callbackPath(location, params));
  expect(response.status).toBe(400);
  expect(response.headers.get("content-type")).toContain("text/html");
  const page = await response.text();
  const [first] = h.failures;
  expect(page).toContain(`Reference: <code>${first?.id ?? "?"}</code>`);
  expect(h.events).toEqual([]);
  expect(browser.cookies.has("whippet_session")).toBe(false);
  // The sign-in cookie is removed on failure too, so it cannot be tried again.
  expect(browser.cookies.has("whippet_oauth")).toBe(false);
  return first?.reason;
}

describe("tampering", () => {
  test("a changed state", async () => {
    expect(await failure(({ params }) => void (params.state = `${params.state ?? ""}x`))).toBe("state_mismatch");
    expect(
      await failure(({ params }) => {
        delete params.state;
      }),
    ).toBe("state_mismatch");
  });

  test("no sign-in cookie (another browser), or a changed one", async () => {
    expect(
      await failure(({ browser }) => {
        browser.cookies.clear();
      }),
    ).toBe("state_missing");
    expect(
      await failure(({ browser }) => {
        const value = browser.cookies.get("whippet_oauth") ?? "";
        browser.cookies.set("whippet_oauth", value.slice(0, -2) + (value.endsWith("A") ? "BB" : "AA"));
      }),
    ).toBe("state_missing");
  });

  test("a cookie made for another provider", async () => {
    const h = harness();
    const browser = new Browser(h.app);
    const location = await browser.start("github");
    const code = await fake.approve(location);
    const response = await browser.get(
      `/auth/fake/callback?code=${code}&state=${location.searchParams.get("state") ?? ""}`,
    );
    expect(response.status).toBe(400);
    expect(h.failures[0]?.reason).toBe("provider_mismatch");
  });

  test("replaying a callback: the cookie is single use, and so is the code", async () => {
    const h = harness();
    const browser = new Browser(h.app);
    const location = await browser.start("fake");
    const code = await fake.approve(location);
    const path = callbackPath(location, { code, state: location.searchParams.get("state") ?? "", iss: fake.issuer });
    const cookies = new Map(browser.cookies);
    expect((await browser.get(path)).status).toBe(303);
    expect((await browser.get(path)).status).toBe(400);
    expect(h.failures[0]?.reason).toBe("state_missing");
    // Even with the old cookie restored (an attacker who copied it), the code cannot be used twice.
    for (const [name, value] of cookies) browser.cookies.set(name, value);
    expect((await browser.get(path)).status).toBe(400);
    expect(h.failures[1]?.reason).toBe("token_failed:status_400_invalid_grant");
  });

  test("an expired sign-in cookie", async () => {
    const realNow = Date.now;
    try {
      expect(
        await failure(() => {
          Date.now = () => realNow() + 601_000;
        }),
      ).toBe("state_missing");
    } finally {
      Date.now = realNow;
    }
  });

  test("a wrong PKCE verifier: a code issued for another challenge", async () => {
    expect(
      await failure(async ({ location, params }) => {
        const other = new URL(location);
        other.searchParams.set("code_challenge", "A".repeat(43));
        params.code = await fake.approve(other);
      }),
    ).toBe("token_failed:status_400_invalid_grant");
  });

  test("a code issued for another redirect URI", async () => {
    expect(
      await failure(async ({ location, params }) => {
        const other = new URL(location);
        other.searchParams.set("redirect_uri", `${REDIRECT_BASE}/auth/fake/callback/`);
        params.code = await fake.approve(other);
      }),
    ).toBe("token_failed:status_400_invalid_grant");
  });

  test("the provider's error is reported by code only", async () => {
    expect(
      await failure(({ params }) => {
        delete params.code;
        params.error = "access_denied";
        params.error_description = "The user said no <script>";
      }),
    ).toBe("provider_error:access_denied");
    expect(await failure(({ params }) => void (params.error = "<b>odd</b>"))).toBe("provider_error:unknown");
    expect(
      await failure(({ params }) => {
        delete params.code;
      }),
    ).toBe("code_missing");
  });

  test("a wrong or missing `iss` parameter (RFC 9207 mix-up defence)", async () => {
    expect(await failure(({ params }) => void (params.iss = "https://evil.example"))).toBe("iss_mismatch");
    expect(
      await failure(({ params }) => {
        delete params.iss;
      }),
    ).toBe("iss_mismatch");
  });

  test("a non-bearer token type", async () => {
    fake.setTokenType("DPoP");
    try {
      expect(await failure(() => undefined)).toBe("token_failed:token_type");
    } finally {
      fake.setTokenType(null);
    }
  });

  test("a userinfo response about someone else", async () => {
    fake.setUserinfoSub("user-43");
    try {
      expect(await failure(() => undefined)).toBe("userinfo_subject");
    } finally {
      fake.setUserinfoSub(null);
    }
  });
});

describe("ID token checks", () => {
  const cases: [string, (claims: Record<string, unknown>, header: Record<string, unknown>) => void, string][] = [
    ["wrong issuer", (c) => void (c.iss = "https://evil.example"), "id_token_issuer"],
    ["wrong audience", (c) => void (c.aud = "someone-else"), "id_token_audience"],
    ["several audiences without azp", (c) => void (c.aud = [CLIENT_ID, "other"]), "id_token_audience"],
    ["azp of another client", (c) => void (c.azp = "other"), "id_token_audience"],
    ["expired", (c) => void (c.exp = Math.floor(Date.now() / 1000) - 120), "id_token_expired"],
    ["issued in the future", (c) => void (c.iat = Math.floor(Date.now() / 1000) + 600), "id_token_issued_at"],
    ["not yet valid", (c) => void (c.nbf = Math.floor(Date.now() / 1000) + 600), "id_token_not_yet_valid"],
    ["wrong nonce", (c) => void (c.nonce = "replayed"), "id_token_nonce"],
    [
      "no nonce",
      (c) => {
        delete c.nonce;
      },
      "id_token_nonce",
    ],
    [
      "no subject",
      (c) => {
        delete c.sub;
      },
      "id_token_subject",
    ],
    ["alg none", (_c, h) => void (h.alg = "none"), "id_token_algorithm"],
    ["alg HS256", (_c, h) => void (h.alg = "HS256"), "id_token_algorithm"],
    ["unknown kid", (_c, h) => void (h.kid = "nope"), "id_token_signature"],
    ["crit header", (_c, h) => void (h.crit = ["exp"]), "id_token_malformed"],
  ];
  for (const [name, change, reason] of cases) {
    test(name, async () => {
      expect(
        await failure(() => {
          fake.tamperNextIdToken(change);
        }),
      ).toBe(reason);
    });
  }

  test("several audiences with azp of this client pass", async () => {
    const h = harness();
    const browser = new Browser(h.app);
    const location = await browser.start("fake");
    const code = await fake.approve(location);
    fake.tamperNextIdToken((c) => {
      c.aud = [CLIENT_ID, "other"];
      c.azp = CLIENT_ID;
    });
    const response = await browser.get(
      callbackPath(location, { code, state: location.searchParams.get("state") ?? "", iss: fake.issuer }),
    );
    expect(response.status).toBe(303);
  });

  test("a token signed by a key that is not in the JWKS", async () => {
    const attacker = await signingKey("RS256", "key-1");
    const published = await fakeProvider();
    try {
      published.useKey(attacker);
      const h = harness({
        providers: [oidc({ id: "fake", issuer: published.issuer, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET })],
      });
      const { response } = await signIn(new Browser(h.app), "fake", published);
      expect(response.status).toBe(400);
      expect(h.failures[0]?.reason).toBe("id_token_signature");
    } finally {
      await published.stop();
    }
  });

  test("a payload changed after signing", async () => {
    // Re-sign nothing: swap the payload of a valid token for another one.
    const h = harness();
    const browser = new Browser(h.app);
    const location = await browser.start("fake");
    const code = await fake.approve(location);
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
      const response = await realFetch(input, init);
      if (!(input instanceof Request ? input.url : input.toString()).endsWith("/token")) return response;
      const json = (await response.json()) as { id_token: string };
      const [header, payload, signature] = json.id_token.split(".");
      const claims = JSON.parse(Buffer.from(payload ?? "", "base64url").toString()) as Record<string, unknown>;
      claims.sub = "admin";
      const changed = Buffer.from(JSON.stringify(claims)).toString("base64url");
      return Response.json({ ...json, id_token: `${header ?? ""}.${changed}.${signature ?? ""}` });
    }) as typeof fetch; // Bun's fetch type also has `preconnect`, which this stand-in never needs.
    try {
      const response = await browser.get(
        callbackPath(location, { code, state: location.searchParams.get("state") ?? "", iss: fake.issuer }),
      );
      expect(response.status).toBe(400);
      expect(h.failures[0]?.reason).toBe("id_token_signature");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("logs", () => {
  test("the default report is one line without codes or tokens", async () => {
    const lines: unknown[][] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => void lines.push(args);
    try {
      const h = harness({}, false);
      const browser = new Browser(h.app);
      const location = await browser.start("fake");
      const code = await fake.approve(location);
      await browser.get(callbackPath(location, { code, state: "wrong" }));
      expect(lines).toHaveLength(1);
      const line = String(lines[0]?.[0]);
      expect(line).toMatch(/^whippet-lang-oauth: sign-in failed \(ref [\w-]{8}, provider fake\): state_mismatch$/);
      expect(line).not.toContain(code);
    } finally {
      console.error = realError;
    }
  });
});
