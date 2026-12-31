/**
 * The accounts system end to end over HTTP (decisions 0560 to 0569): sign-up, confirmation, sign-in, remember me,
 * password reset, settings, API tokens and signing out everywhere, with plain form posts as a browser without
 * JavaScript sends them.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  currentUser,
  emailCode,
  magicLink,
  memoryAccountStore,
  oauthSignIn,
  requireUser,
  sqliteAccountStore,
} from "../../src/accounts/index";
import { Database } from "bun:sqlite";
import { whippet } from "../../src/elysia";
import { accountsApp, browser, lastEmail, pathOf, SECRET } from "./helpers";

const ADA = { name: "Ada", email: "ada@example.com", password: "correct horse battery" };

async function signedUp(app = accountsApp()) {
  const visitor = browser(app);
  const response = await visitor.post("/auth/sign-up", ADA);
  expect(response.status).toBe(303);
  return { app, visitor };
}

describe("signing up and confirming the address", () => {
  test("sign-up signs in, sends a confirmation link, and the link confirms once", async () => {
    const { visitor } = await signedUp();
    expect(visitor.jar.has("whippet_session")).toBe(true);
    const mail = await lastEmail(ADA.email);
    expect(mail?.subject).toBe("Confirm your email address");
    expect(await visitor.text("/auth/settings")).toContain("(not confirmed yet)");
    const confirm = await visitor.get(pathOf(mail?.link ?? ""));
    expect(confirm.headers.get("location")).toBe("/auth/settings?notice=email-verified");
    expect(await visitor.text("/auth/settings?notice=email-verified")).toContain("Your email address is confirmed.");
    const again = await visitor.get(pathOf(mail?.link ?? ""));
    expect(again.headers.get("location")).toBe("/auth/sign-in?notice=link-expired");
  });

  test("a taken address and a short password come back with messages and the typed values", async () => {
    const { app } = await signedUp();
    const other = browser(app);
    const taken = await other.post("/auth/sign-up", { ...ADA, name: "Other" });
    expect(taken.headers.get("location")).toBe("/auth/sign-up");
    const page = await other.text("/auth/sign-up");
    expect(page).toContain("This address cannot be used.");
    expect(page).toContain('value="Other"');
    expect(page).not.toContain(ADA.password);
    await other.post("/auth/sign-up", { ...ADA, email: "b@example.com", password: "short" });
    expect(await other.text("/auth/sign-up")).toContain("Use at least 8 characters.");
  });

  test('with verifyEmail: "required" a new user signs in only once confirmed', async () => {
    const app = accountsApp({ verifyEmail: "required" });
    const visitor = browser(app);
    const response = await visitor.post("/auth/sign-up", ADA);
    expect(response.headers.get("location")).toBe("/auth/sign-in?notice=check-email");
    expect(visitor.jar.has("whippet_session")).toBe(false);
    await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect(await visitor.text("/auth/sign-in")).toContain("Confirm your email address first.");
    const mail = await lastEmail(ADA.email);
    await visitor.get(pathOf(mail?.link ?? ""));
    const signIn = await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect(signIn.headers.get("location")).toBe("/");
  });
});

describe("signing in and out", () => {
  test("the right password signs in under a new session; sign-out ends it", async () => {
    const { app } = await signedUp();
    const visitor = browser(app);
    const wrong = await visitor.post("/auth/sign-in", { email: ADA.email, password: "nope-nope" });
    expect(wrong.headers.get("location")).toBe("/auth/sign-in");
    const page = await visitor.text("/auth/sign-in");
    expect(page).toContain('<p class="auth-error" role="alert">Wrong email or password.</p>');
    expect(page).toContain('value="ada@example.com"');
    const right = await visitor.post("/auth/sign-in", { email: "ADA@example.com", password: ADA.password });
    expect(right.headers.get("location")).toBe("/");
    expect((await visitor.get("/auth/settings")).status).toBe(200);
    const out = await visitor.post("/auth/sign-out");
    expect(out.headers.get("location")).toBe("/");
    expect((await visitor.get("/auth/settings")).headers.get("location")).toBe("/auth/sign-in");
  });

  test("remember me keeps a device signed in after the session ends, rotating its cookie", async () => {
    const { app } = await signedUp();
    const visitor = browser(app);
    await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password, remember: "on" });
    const first = visitor.jar.get("whippet_remember");
    expect(first).toMatch(/^[\w-]{43}\.[\w-]{43}$/);
    visitor.jar.delete("whippet_session");
    expect((await visitor.get("/auth/settings")).status).toBe(200);
    expect(visitor.jar.get("whippet_remember")).not.toBe(first);
    expect(visitor.jar.has("whippet_session")).toBe(true);
    await visitor.post("/auth/sign-out");
    expect(visitor.jar.has("whippet_remember")).toBe(false);
  });

  test("a stolen remember cookie used after rotation signs the account out everywhere", async () => {
    const { app } = await signedUp();
    const owner = browser(app);
    await owner.post("/auth/sign-in", { email: ADA.email, password: ADA.password, remember: "on" });
    const copied = owner.jar.get("whippet_remember") ?? "";
    owner.jar.delete("whippet_session");
    await owner.get("/auth/settings"); // rotates the owner's cookie
    // Past the grace period for requests in flight, the old secret is a copy.
    const realNow = Date.now;
    Date.now = () => realNow() + 120_000;
    try {
      const thief = browser(app);
      thief.jar.set("whippet_remember", copied);
      expect((await thief.get("/auth/settings")).status).toBe(303);
      expect((await owner.get("/auth/settings")).status).toBe(303);
    } finally {
      Date.now = realNow;
    }
  });
});

describe("resetting a password", () => {
  test("the link works once, signs in, and ends other sessions", async () => {
    const { app, visitor: other } = await signedUp();
    const visitor = browser(app);
    const asked = await visitor.post("/auth/forgot-password", { email: ADA.email });
    expect(asked.headers.get("location")).toBe("/auth/forgot-password?notice=reset-sent");
    const unknown = await visitor.post("/auth/forgot-password", { email: "nobody@example.com" });
    expect(unknown.headers.get("location")).toBe(asked.headers.get("location"));
    const mail = await lastEmail(ADA.email);
    expect(mail?.subject).toBe("Reset your password");
    const link = pathOf(mail?.link ?? "");
    expect(await visitor.text(link)).toContain('name="token"');
    const token = new URL(mail?.link ?? "").searchParams.get("token") ?? "";
    const reset = await visitor.post("/auth/reset-password", { token, password: "a brand new password" });
    expect(reset.headers.get("location")).toBe("/");
    expect((await other.get("/auth/settings")).status).toBe(303);
    expect(await visitor.text(link)).toContain("That link has expired or was already used.");
    const reused = await visitor.post("/auth/reset-password", { token, password: "another new password" });
    expect(reused.headers.get("location")).toBe("/auth/forgot-password?notice=link-expired");
    const signIn = await browser(app).post("/auth/sign-in", { email: ADA.email, password: "a brand new password" });
    expect(signIn.headers.get("location")).toBe("/");
  });

  test("an expired link is refused", async () => {
    const { app } = await signedUp(accountsApp({ tokens: { reset: "1m" } }));
    const visitor = browser(app);
    await visitor.post("/auth/forgot-password", { email: ADA.email });
    const token = new URL((await lastEmail(ADA.email))?.link ?? "").searchParams.get("token") ?? "";
    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      const reset = await visitor.post("/auth/reset-password", { token, password: "a brand new password" });
      expect(reset.headers.get("location")).toBe("/auth/forgot-password?notice=link-expired");
    } finally {
      Date.now = realNow;
    }
  });
});

describe("account settings", () => {
  test("changing the address waits for the new address to confirm", async () => {
    const { visitor } = await signedUp();
    const wrong = await visitor.post("/auth/settings/email", { email: "new@example.com", current: "nope-nope" });
    expect(wrong.headers.get("location")).toBe("/auth/settings");
    expect(await visitor.text("/auth/settings")).toContain("That is not your current password.");
    await visitor.post("/auth/settings/email", { email: "new@example.com", current: ADA.password });
    expect(await visitor.text("/auth/settings")).toContain(ADA.email);
    const mail = await lastEmail("new@example.com");
    await visitor.get(pathOf(mail?.link ?? ""));
    expect(await visitor.text("/auth/settings")).toContain("new@example.com");
  });

  test("changing the password signs out other devices but not this one", async () => {
    const { app, visitor } = await signedUp();
    const laptop = browser(app);
    await laptop.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    const changed = await visitor.post("/auth/settings/password", {
      current: ADA.password,
      password: "the next password",
    });
    expect(changed.headers.get("location")).toBe("/auth/settings?notice=password-changed");
    expect((await visitor.get("/auth/settings")).status).toBe(200);
    expect((await laptop.get("/auth/settings")).status).toBe(303);
  });

  test("sign out everywhere and deleting the account", async () => {
    const { app, visitor } = await signedUp();
    const laptop = browser(app);
    await laptop.post("/auth/sign-in", { email: ADA.email, password: ADA.password, remember: "on" });
    await visitor.post("/auth/settings/sign-out-everywhere");
    expect((await laptop.get("/auth/settings")).status).toBe(303);
    await laptop.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    const refused = await laptop.post("/auth/settings/delete", {
      confirm: "someone@example.com",
      current: ADA.password,
    });
    expect(refused.headers.get("location")).toBe("/auth/settings");
    const deleted = await laptop.post("/auth/settings/delete", { confirm: ADA.email, current: ADA.password });
    expect(deleted.headers.get("location")).toBe("/?notice=account-deleted");
    const signIn = await browser(app).post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect(signIn.headers.get("location")).toBe("/auth/sign-in");
  });
});

describe("personal API tokens", () => {
  const apiRoot = join(mkdtempSync(join(tmpdir(), "whippet-accounts-")), "api");
  mkdirSync(apiRoot);
  writeFileSync(
    join(apiRoot, "me.ts"),
    `import { requireUser } from ${JSON.stringify(join(import.meta.dir, "../../src/accounts/index.ts"))};
export function GET({ ctx }) { return { email: requireUser(ctx).email }; }
export function POST({ ctx }) { requireUser(ctx, { scope: "posts:write" }); return { ok: true }; }`,
  );

  test("a token is shown once, works as Bearer under /api only, respects scopes, and can be revoked", async () => {
    const app = new Elysia().use(
      whippet({
        secret: SECRET,
        session: {},
        email: { from: "hello@example.com", transport: "test" },
        api: apiRoot,
        accounts: { store: memoryAccountStore(), apiTokens: { scopes: ["posts:read", "posts:write"] } },
      }),
    );
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", ADA);
    const created = await visitor.post("/auth/settings/tokens", { name: "CI", scopes: ["posts:read"], days: "30" });
    expect(created.headers.get("location")).toBe("/auth/settings");
    const page = await visitor.text("/auth/settings");
    const token = /whp_[\w-]{43}/.exec(page)?.[0] ?? "";
    expect(token).not.toBe("");
    expect(await visitor.text("/auth/settings")).not.toContain(token);
    const call = (method: string, value: string) =>
      app.handle(new Request("http://localhost/api/me", { method, headers: { authorization: `Bearer ${value}` } }));
    expect(await (await call("GET", token)).json()).toEqual({ email: ADA.email });
    expect((await call("POST", token)).status).toBe(403);
    const missing = await call("GET", "whp_" + "x".repeat(43));
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toBe("Bearer");
    // A token does not sign in a page.
    const settings = await app.handle(
      new Request("http://localhost/auth/settings", { headers: { authorization: `Bearer ${token}` } }),
    );
    expect(settings.status).toBe(303);
    const id = /name="id" value="([^"]+)"/.exec(page)?.[1] ?? "";
    await visitor.post("/auth/settings/tokens/revoke", { id });
    expect((await call("GET", token)).status).toBe(401);
  });
});

describe("providers", () => {
  test("a magic link signs in once, from a page with a button", async () => {
    const app = accountsApp({ providers: [magicLink()] });
    await browser(app).post("/auth/sign-up", ADA);
    const visitor = browser(app);
    expect(await visitor.text("/auth/sign-in")).toContain('action="/auth/sign-in/magic-link"');
    const sent = await visitor.post("/auth/sign-in/magic-link", { email: ADA.email });
    expect(sent.headers.get("location")).toBe("/auth/sign-in?notice=link-sent");
    const unknown = await visitor.post("/auth/sign-in/magic-link", { email: "nobody@example.com" });
    expect(unknown.headers.get("location")).toBe(sent.headers.get("location"));
    const mail = await lastEmail(ADA.email);
    expect(mail?.subject).toBe("Your sign-in link");
    expect(await visitor.text(pathOf(mail?.link ?? ""))).toContain("Continue");
    const token = new URL(mail?.link ?? "").searchParams.get("token") ?? "";
    expect((await visitor.post("/auth/sign-in/magic-link", { token })).headers.get("location")).toBe("/");
    const reused = await browser(app).post("/auth/sign-in/magic-link", { token });
    expect(reused.headers.get("location")).toBe("/auth/sign-in");
  });

  test("an emailed code signs in once; five wrong codes throw the code away", async () => {
    const app = accountsApp({ providers: [emailCode()] });
    await browser(app).post("/auth/sign-up", ADA);
    const visitor = browser(app);
    const sent = await visitor.post("/auth/sign-in/email-code", { email: ADA.email });
    expect(sent.headers.get("location")).toBe("/auth/code?email=ada%40example.com&notice=code-sent");
    const code = (await lastEmail(ADA.email))?.code ?? "";
    expect(code).toMatch(/^\d{6}$/);
    const wrongCode = code === "000000" ? "111111" : "000000";
    const wrong = await visitor.post("/auth/sign-in/email-code", { email: ADA.email, code: wrongCode });
    expect(wrong.headers.get("location")).toBe("/auth/code?email=ada%40example.com");
    expect(await visitor.text("/auth/code?email=ada%40example.com")).toContain("Wrong email or password.");
    const right = await visitor.post("/auth/sign-in/email-code", { email: ADA.email, code });
    expect(right.headers.get("location")).toBe("/");

    const other = browser(app);
    await other.post("/auth/sign-in/email-code", { email: ADA.email });
    const next = (await lastEmail(ADA.email))?.code ?? "";
    const bad = next === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i += 1) await other.post("/auth/sign-in/email-code", { email: ADA.email, code: bad });
    const late = await other.post("/auth/sign-in/email-code", { email: ADA.email, code: next });
    expect(late.headers.get("location")).toBe("/auth/code?email=ada%40example.com");
  });
});

describe("routes and pages", () => {
  test("routes move and turn off; signed-out visitors go to the moved sign-in page", async () => {
    const app = accountsApp({ routes: { signIn: "/login", signUp: false, settings: "/account" } });
    expect((await app.handle(new Request("http://localhost/login"))).status).toBe(200);
    expect((await app.handle(new Request("http://localhost/auth/sign-up"))).status).toBe(404);
    expect((await app.handle(new Request("http://localhost/account"))).headers.get("location")).toBe("/login");
    expect(await (await app.handle(new Request("http://localhost/login"))).text()).not.toContain("Create an account");
  });

  test("a page of the app at the same path wins over the built-in one; the post stays", async () => {
    const pages = join(import.meta.dir, "fixture/pages");
    const app = accountsApp({}, { pages });
    const visitor = browser(app);
    expect(await visitor.text("/auth/sign-in")).toContain("<h1>Our own sign-in</h1>");
    await visitor.post("/auth/sign-up", ADA);
    expect(await visitor.text("/")).toContain("<p>Ada</p>");
  });

  test("currentUser and requireUser read the request's user", async () => {
    const app = accountsApp()
      .get("/who", ({ whippet: ctx }) => currentUser(ctx)?.email ?? "nobody")
      .get("/must", ({ whippet: ctx }) => requireUser(ctx).name);
    const visitor = browser(app);
    expect(await visitor.text("/who")).toBe("nobody");
    expect((await visitor.get("/must")).headers.get("location")).toBe("/auth/sign-in");
    await visitor.post("/auth/sign-up", ADA);
    expect(await visitor.text("/who")).toBe(ADA.email);
    expect(await visitor.text("/must")).toBe("Ada");
  });
});

describe("stores", () => {
  test("the SQLite store keeps users and tokens, with unique addresses", async () => {
    const app = accountsApp({ store: sqliteAccountStore(new Database(":memory:")) });
    const { visitor } = await signedUp(app);
    expect(await visitor.text("/auth/settings")).toContain(ADA.email);
    const again = await browser(app).post("/auth/sign-up", ADA);
    expect(again.headers.get("location")).toBe("/auth/sign-up");
    await visitor.post("/auth/settings/sign-out-everywhere");
    expect(
      (await browser(app).post("/auth/sign-in", { email: ADA.email, password: ADA.password })).headers.get("location"),
    ).toBe("/");
  });

  test("a seeded memory store signs in its demo users", async () => {
    const app = accountsApp({ store: memoryAccountStore({ users: [{ id: "1", ...ADA, verified: true }] }) });
    const response = await browser(app).post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect(response.headers.get("location")).toBe("/");
  });
});

describe("OAuth", () => {
  test("oauthSignIn creates, then finds by the linked identity, and signs in with a new session", async () => {
    const profile = (email: string | null, emailVerified: boolean) => ({ id: "42", email, emailVerified, name: "Ada" });
    const onSignIn = oauthSignIn();
    const app = accountsApp()
      .get(
        "/callback",
        async ({ request }) =>
          (await onSignIn({ provider: "github", profile: profile(ADA.email, true), request })) ?? "",
      )
      .get(
        "/callback-unverified",
        async ({ request }) =>
          (await oauthSignIn({ createUsers: false })({
            provider: "gitlab",
            profile: profile("eve@example.com", false),
            request,
          })) ?? "",
      )
      .get("/who", ({ whippet: ctx }) => currentUser(ctx)?.email ?? "nobody");
    const visitor = browser(app);
    expect(await visitor.text("/callback")).toBe("/");
    expect(await visitor.text("/who")).toBe(ADA.email);
    const again = browser(app);
    await again.get("/callback");
    expect(await again.text("/who")).toBe(ADA.email);
    expect((await browser(app).get("/callback-unverified")).status).toBe(500);
  });
});
