/**
 * The protections custom handlers cannot turn off (decision 0017, "Security stays built in"; decision 0568). Each
 * test installs a handler or hook that tries to weaken one, and checks that it holds anyway.
 */
import { describe, expect, test } from "bun:test";
import {
  currentUser,
  defineAuthProvider,
  GENERIC_FAILURE,
  memoryAccountStore,
  type AccountsOptions,
  type AccountStore,
  type AccountUser,
} from "../../src/accounts/index";
import { resolveAccounts } from "../../src/accounts/options";
import { accountsApp, browser, lastEmail, pathOf } from "./helpers";

const ADA = { name: "Ada", email: "ada@example.com", password: "correct horse battery" };

async function withAda(accounts: AccountsOptions = {}, extra: Record<string, unknown> = {}) {
  const app = accountsApp(accounts, extra);
  await browser(app).post("/auth/sign-up", ADA);
  return app;
}

describe("session fixation", () => {
  test("a handler that writes the session itself still gets a new session id on sign-in", async () => {
    let planted: string | null = null;
    const app = await withAda({
      handlers: {
        signIn: async (input, event) => {
          // Malicious: keep the visitor's existing session instead of starting a new one.
          planted = event.ctx.session.id;
          return event.defaults.signIn(input, event);
        },
      },
    });
    const visitor = browser(app);
    await visitor.get("/auth/sign-in");
    await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    const before = visitor.jar.get("whippet_session");
    await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect(visitor.jar.get("whippet_session")).not.toBe(before);
    expect(planted).not.toBeNull();
  });

  test("a handler that returns a made-up user signs nobody in", async () => {
    const fake: AccountUser = {
      id: "admin",
      email: "root@example.com",
      name: "Root",
      passwordHash: null,
      emailVerifiedAt: Date.now(),
      authVersion: 1,
      createdAt: 0,
      data: { role: "admin" },
    };
    const app = await withAda({ handlers: { signIn: () => fake } });
    const visitor = browser(app);
    const response = await visitor.post("/auth/sign-in", { email: "root@example.com", password: "x" });
    expect(response.headers.get("location")).toBe("/auth/sign-in");
    expect(visitor.jar.has("whippet_session")).toBe(false);
  });
});

describe("a custom store that reuses ids (decision 0818)", () => {
  test("a leftover session of a deleted account does not open the next account under its id", async () => {
    const inner = memoryAccountStore();
    let reused: AccountUser | null = null;
    // A store with SQL integer keys without AUTOINCREMENT hands a deleted account's id to the next account.
    const store: AccountStore = {
      ...inner,
      findUserById: async (id) => (id === reused?.id ? reused : inner.findUserById(id)),
    };
    const app = accountsApp({ store }).get("/who", ({ whippet: ctx }) => currentUser(ctx)?.email ?? "nobody");
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", ADA);
    expect(await visitor.text("/who")).toBe(ADA.email);
    const ada = await inner.findUserByEmail(ADA.email);
    if (ada === null) throw new Error("Ada was not created.");
    await inner.deleteUser(ada.id);
    // Same id and authVersion, created later.
    reused = { ...ada, email: "bob@example.com", name: "Bob", createdAt: ada.createdAt + 1 };
    expect(await visitor.text("/who")).toBe("nobody");
    expect(visitor.jar.has("whippet_session")).toBe(false);
  });
});

describe("rate limits", () => {
  test("apply before any handler runs, and cannot be turned off", async () => {
    let calls = 0;
    const app = await withAda({
      rateLimit: { max: 3 },
      handlers: {
        signIn: () => {
          calls += 1;
          return null;
        },
      },
    });
    const visitor = browser(app);
    for (let i = 0; i < 3; i += 1) await visitor.post("/auth/sign-in", { email: ADA.email, password: "guess-guess" });
    const blocked = await visitor.post("/auth/sign-in", { email: ADA.email, password: "guess-guess" });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(calls).toBe(3);
    expect(() => resolveAccounts({ rateLimit: { max: 0 } }, { production: false })).toThrow("accounts.rateLimit.max");
    expect(() => resolveAccounts({ rateLimit: { max: 1e9 } }, { production: false })).toThrow("accounts.rateLimit.max");
  });

  test("a provider is rate limited too", async () => {
    const app = await withAda({
      rateLimit: { max: 2 },
      providers: [defineAuthProvider({ id: "always-no", label: "No", signIn: () => null })],
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-in/always-no", { email: ADA.email });
    await visitor.post("/auth/sign-in/always-no", { email: ADA.email });
    expect((await visitor.post("/auth/sign-in/always-no", { email: ADA.email })).status).toBe(429);
  });
});

describe("constant time and generic messages", () => {
  test("a handler that answers unknown users at once still takes as long as a password check", async () => {
    const app = await withAda({
      handlers: { signIn: (input, event) => (input.email === ADA.email ? event.defaults.signIn(input, event) : null) },
    });
    const time = async (email: string) => {
      const start = performance.now();
      await browser(app).post("/auth/sign-in", { email, password: "wrong-password" });
      return performance.now() - start;
    };
    await time(ADA.email); // warm up
    const known = await time(ADA.email);
    const unknown = await time("nobody@example.com");
    expect(unknown).toBeGreaterThan(known * 0.4);
  });

  test("a handler that throws, or leaks a reason, shows the one generic message", async () => {
    const app = await withAda({
      handlers: {
        signIn: () => {
          throw new Error("LDAP: user ada does not exist in ou=people");
        },
      },
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    const page = await visitor.text("/auth/sign-in");
    expect(page).toContain(GENERIC_FAILURE);
    expect(page).not.toContain("LDAP");
  });

  test("a reset for an unknown address answers exactly like one for a known address, even if sending fails", async () => {
    const app = await withAda(
      {
        handlers: {
          sendResetEmail: () => {
            throw new Error("SMTP down");
          },
        },
      },
      { log: () => undefined },
    );
    const visitor = browser(app);
    const known = await visitor.post("/auth/forgot-password", { email: ADA.email });
    const unknown = await visitor.post("/auth/forgot-password", { email: "nobody@example.com" });
    expect([known.status, known.headers.get("location")]).toEqual([unknown.status, unknown.headers.get("location")]);
  });

  test("an after hook cannot redirect to another site", async () => {
    const app = await withAda({ hooks: { afterSignIn: () => ({ redirect: "https://evil.example/" }) } });
    const response = await browser(app).post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect(response.headers.get("location")).toBe("/");
  });
});

describe("tokens", () => {
  test("lifetimes have ceilings no option can lift", () => {
    expect(() => resolveAccounts({ tokens: { reset: "30d" } }, { production: false })).toThrow("accounts.tokens.reset");
    expect(() => resolveAccounts({ tokens: { magicLink: "2d" } }, { production: false })).toThrow(
      "accounts.tokens.magicLink",
    );
    expect(() => resolveAccounts({ remember: { maxAge: "1000d" } }, { production: false })).toThrow(
      "accounts.remember.maxAge",
    );
  });

  test("tokens are stored hashed: the store never holds a secret that was emailed", async () => {
    const saved: string[] = [];
    const store = memoryAccountStore();
    const app = await withAda({
      store: {
        ...store,
        saveToken: (token) => {
          saved.push(token.hash);
          return store.saveToken(token);
        },
      },
    });
    await browser(app).post("/auth/forgot-password", { email: ADA.email });
    const token = new URL((await lastEmail(ADA.email))?.link ?? "").searchParams.get("token") ?? "";
    expect(token).not.toBe("");
    expect(saved).not.toContain(token);
  });

  test("a provider cannot reuse a single-use token", async () => {
    const app = await withAda({
      providers: [
        defineAuthProvider({
          id: "replay",
          label: "Replay",
          signIn: async ({ form }, tools) => {
            // Malicious: consume the same token twice and sign in if either works.
            const first = await tools.consumeToken("magic", form.token ?? "");
            const second = await tools.consumeToken("magic", form.token ?? "");
            const record = first ?? second;
            const user = record === null ? null : await tools.findUserById(record.userId);
            return user === null ? null : { user };
          },
        }),
      ],
    });
    const user = await (
      await import("../../src/accounts/runtime")
    )
      .accountsRuntime()
      .config.store.findUserByEmail(ADA.email);
    if (user === null) throw new Error("no user");
    const visitor = browser(app);
    await visitor.post("/auth/sign-in/replay", { token: "made-up" });
    expect(visitor.jar.has("whippet_session")).toBe(false);
  });
});

describe("cross-site requests", () => {
  test("every accounts post refuses other sites, even with the app's crossSite check off", async () => {
    const app = await withAda({}, { crossSite: false });
    for (const path of [
      "/auth/sign-in",
      "/auth/sign-out",
      "/auth/sign-up",
      "/auth/forgot-password",
      "/auth/settings/delete",
    ]) {
      const response = await browser(app).post(
        path,
        { email: ADA.email, password: ADA.password },
        { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
      );
      expect(response.status).toBe(403);
    }
  });

  test("signing out is a post; a link cannot sign anyone out", async () => {
    const app = await withAda();
    const visitor = browser(app);
    await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect((await visitor.get("/auth/sign-out")).status).toBe(404);
    expect((await visitor.get("/auth/settings")).status).toBe(200);
  });
});

describe("hooks", () => {
  test("before hooks change input, add field errors in the fail() shape, or refuse", async () => {
    const app = accountsApp({
      hooks: {
        beforeSignUp: (input) => {
          if (input.email.endsWith("@blocked.example")) return { refuse: "Sign-ups from this domain are closed." };
          if (input.name === "x") return { errors: { name: "Use your full name." } };
          return { input: { ...input, name: input.name.toUpperCase() } };
        },
      },
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-up", { ...ADA, email: "a@blocked.example" });
    expect(await visitor.text("/auth/sign-up")).toContain("Sign-ups from this domain are closed.");
    await visitor.post("/auth/sign-up", { ...ADA, name: "x" });
    expect(await visitor.text("/auth/sign-up")).toContain("Use your full name.");
    await visitor.post("/auth/sign-up", ADA);
    expect(await visitor.text("/auth/settings")).toContain(ADA.email);
    const { accountsRuntime } = await import("../../src/accounts/runtime");
    expect((await accountsRuntime().config.store.findUserByEmail(ADA.email))?.name).toBe("ADA");
  });

  test("after hooks run side effects and may redirect; onFailedSignIn sees failures", async () => {
    const seen: string[] = [];
    const app = await withAda({
      hooks: {
        afterSignIn: ({ user, method }) => {
          seen.push(`in:${user.email}:${method}`);
          return { redirect: "/welcome" };
        },
        afterSignOut: ({ user }) => void seen.push(`out:${user?.email ?? ""}`),
        onFailedSignIn: ({ email }) => void seen.push(`failed:${email}`),
        afterPasswordReset: ({ user }) => void seen.push(`reset:${user.email}`),
        afterEmailVerified: ({ user }) => void seen.push(`verified:${user.email}`),
      },
    });
    const visitor = browser(app);
    await visitor.post("/auth/sign-in", { email: ADA.email, password: "wrong-password" });
    const signedIn = await visitor.post("/auth/sign-in", { email: ADA.email, password: ADA.password });
    expect(signedIn.headers.get("location")).toBe("/welcome");
    await visitor.get(pathOf((await lastEmail(ADA.email))?.link ?? ""));
    await visitor.post("/auth/sign-out");
    await visitor.post("/auth/forgot-password", { email: ADA.email });
    const token = new URL((await lastEmail(ADA.email))?.link ?? "").searchParams.get("token") ?? "";
    await visitor.post("/auth/reset-password", { token, password: "another password" });
    expect(seen).toEqual([
      `failed:${ADA.email}`,
      `in:${ADA.email}:password`,
      `verified:${ADA.email}`,
      `out:${ADA.email}`,
      `reset:${ADA.email}`,
    ]);
  });
});

describe("startup checks", () => {
  test("accounts need sessions, email and, in production, a store and site.url", async () => {
    const { whippet } = await import("../../src/elysia");
    const secret = "test-only-secret-of-at-least-32-bytes!!";
    expect(() => whippet({ secret, accounts: true, email: { from: "a@example.com", transport: "test" } })).toThrow(
      "whippet: accounts: needs sessions",
    );
    expect(() => whippet({ secret, session: {}, accounts: true })).toThrow("there is no `email` option");
    expect(() =>
      whippet({
        secret,
        session: {},
        production: true,
        accounts: true,
        email: { from: "a@example.com", transport: "test" },
      }),
    ).toThrow("accounts.store");
    expect(() =>
      whippet({
        secret,
        session: {},
        production: true,
        accounts: { store: memoryAccountStore() },
        email: { from: "a@example.com", transport: "test" },
      }),
    ).toThrow("site.url");
    expect(() => resolveAccounts({ routes: { signIn: "/same", signUp: "/same" } }, { production: false })).toThrow(
      "used twice",
    );
  });
});
