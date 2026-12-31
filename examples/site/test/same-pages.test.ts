/**
 * Milestone 3's acceptance check: the fresh project (`examples/site`, through `createApp` as `whippet dev` and
 * `whippet start` run it) and an existing Elysia app (`examples/dropin`, which mounts the same pages with
 * `app.use(whippet(...))`) answer the same requests with the same status, headers and HTML, and handle sign-in
 * and sign-out (the accounts system at /login and /logout, decision 0569) the same way.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";
import extendApp from "../app/server";

// The config reads the secret from the environment, as a deployed site would.
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";

const root = join(import.meta.dir, "..");
// In development mode, as `whippet dev` runs it: the drop-in app is not in production under `bun test` either, so
// both use the same cookie name and flags (`__Host-` and `Secure` are for production).
// `app/server.ts` (sign-in and sign-out) is applied the way `whippet dev` and `whippet start` apply it (decision 0121).
const site = extendApp(await createApp(await loadConfig(root), { root, dev: true }));
const { app: dropin } = await import("../../dropin/app");

interface Answer {
  readonly status: number;
  readonly type: string | null;
  readonly location: string | null;
  /** Set by `app/middleware/language.ts` on every page and server route (decision 0212). */
  readonly language: string | null;
  readonly body: string;
}

async function ask(app: { handle(request: Request): Promise<Response> }, path: string): Promise<Answer> {
  const response = await app.handle(new Request(`http://localhost${path}`));
  return {
    status: response.status,
    type: response.headers.get("content-type"),
    location: response.headers.get("location"),
    language: response.headers.get("content-language"),
    // The error id is random per request; everything else must match.
    body: (await response.text()).replace(/<code>[\w-]{36}<\/code>/, "<code>id</code>"),
  };
}

/** Request paths, the status both apps must answer with, and a piece of the HTML. */
const CASES: readonly (readonly [string, number, string])[] = [
  ["/", 200, "<h1>Welcome</h1>"],
  ["/about", 200, "an experiment, built out of curiosity"],
  ["/users", 200, '<a href="/users/2">Grace Hopper</a>'],
  ["/users/1", 200, "<p>User 1, showing the profile tab.</p>"],
  ["/users/2?tab=posts", 200, "<p>User 2, showing the posts tab.</p>"],
  ["/users/99", 404, "<h1>Page not found</h1>"],
  ["/users/abc", 404, "<h1>Page not found</h1>"],
  ["/users/1?tab=secret", 400, "<h1>Bad request</h1>"],
  ["/docs/guide/routing", 200, "<p>You asked for guide › routing.</p>"],
  ["/users/me", 303, ""],
  ["/login", 200, '<form method="post" action="/login">'],
  ["/login?notice=signed-out", 200, '<p class="auth-notice" role="status">You are signed out.</p>'],
  [`/login?notice=${"x".repeat(41)}`, 400, "<h1>Bad request</h1>"],
  ["/no/such/page", 404, "<h1>Page not found</h1>"],
  ["/robots.txt", 200, "User-agent: *"],
  ["/%2e%2e/whippet.config.ts", 404, "<h1>Page not found</h1>"],
  ["/..%2fwhippet.config.ts", 404, "<h1>Page not found</h1>"],
  // Server routes, middleware, error pages, head tags and the sitemap (decisions 0210 to 0215).
  ["/api/users/1", 200, '{"id":1,"name":"Ada Lovelace"'],
  ["/api/users/abc", 404, '{"status":404,"error":"Not found"}'],
  ["/api/users/99", 404, '{"status":404,"error":"Not found"}'],
  ["/api/nothing", 404, '{"status":404,"error":"Not found"}'],
  ["/api/me", 401, '{"status":401,"error":"Sign in first."}'],
  ["/oops", 500, "<p>Error: The /oops page fails on purpose.</p>"],
  ["/sitemap.xml", 200, "<loc>https://example.com/about</loc>"],
  // The German locale: the same files under /de, with the messages of app/locales/de.json (decisions 0290 to 0299).
  ["/de", 200, "<h1>Willkommen</h1>"],
  ["/de/about", 200, "<h1>Über Whippet</h1><p>Whippet ist ein Experiment"],
  ["/de/users", 200, '<a href="/de/users">Benutzer</a>'],
  ["/de/users/1", 200, "<p>User 1, showing the profile tab.</p>"],
  ["/de/no/such/page", 404, '<html lang="de">'],
];

describe("the fresh project and the drop-in app serve the same pages", () => {
  test.each(CASES)("%s", async (path, status, html) => {
    const [fresh, existing] = await Promise.all([ask(site, path), ask(dropin, path)]);
    expect(existing).toEqual(fresh);
    expect(fresh.status).toBe(status);
    expect(fresh.body).toContain(html);
  });

  test("pages render inside the layout, which reads the session", async () => {
    const { body } = await ask(site, "/about");
    expect(body).toStartWith('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">');
    expect(body).toContain("<p>Not signed in.</p>");
    expect(body).toContain("<main><h1>About</h1><p>Whippet is an experiment");
  });

  test("a page for signed-in visitors redirects the others to /login", async () => {
    expect((await ask(site, "/users/me")).location).toBe("/login");
  });

  test("pages and server routes carry the middleware's header; 404 pages do not", async () => {
    expect((await ask(site, "/")).language).toBe("en");
    expect((await ask(site, "/api/users/1")).language).toBe("en");
    expect((await ask(site, "/no/such/page")).language).toBeNull();
  });

  test("a page's title and description reach the head through the layout and @whippetHead", async () => {
    const { body } = await ask(site, "/about");
    expect(body).toContain("<title>About · Whippet example site</title>");
    expect(body).toContain('<meta name="description" content="What Whippet is: an experiment');
    expect(body).toContain('<link rel="canonical" href="https://example.com/about">');
    expect(body).toContain('<meta property="og:title" content="About">');
  });

  test("the about page's imported images are responsive and served by both apps (decision 0370)", async () => {
    const { body } = await ask(site, "/about");
    expect(body).toMatch(/<img src="\/_whippet\/assets\/harbour\.[a-f0-9]{16}\.jpg" alt="A harbour at dusk[^"]*"/);
    expect(body).toContain('width="1600" height="900" srcset="/_whippet/assets/harbour.');
    expect(body).toContain('loading="eager" fetchpriority="high"');
    for (const url of [...body.matchAll(/\/_whippet\/assets\/[\w.-]+/g)].map((match) => match[0])) {
      for (const app of [site, dropin]) {
        expect((await app.handle(new Request(`http://localhost${url}`))).status).toBe(200);
      }
    }
  });

  test("the sitemap lists static pages, not excluded or parameterised ones", async () => {
    const { body } = await ask(site, "/sitemap.xml");
    expect(body).toContain("<loc>https://example.com/</loc>");
    expect(body).not.toContain("/login");
    expect(body).not.toContain("/users/me");
    expect(body).not.toContain(":id");
  });

  test("a German page names its language, links its English version and translates its head", async () => {
    const { body, language } = await ask(site, "/de/about");
    expect(language).toBe("de");
    expect(body).toStartWith('<!DOCTYPE html><html lang="de">');
    expect(body).toContain("<title>Über Whippet · Whippet-Beispielseite</title>");
    expect(body).toContain('<link rel="canonical" href="https://example.com/de/about">');
    expect(body).toContain('<link rel="alternate" hreflang="en" href="https://example.com/about">');
    expect(body).toContain('<link rel="alternate" hreflang="x-default" href="https://example.com/about">');
    expect(body).toContain('<a href="/about" hreflang="en" lang="en">EN</a>');
  });

  test("the sitemap lists every page in both languages with its alternates", async () => {
    const { body } = await ask(site, "/sitemap.xml");
    expect(body).toContain(
      '<url><loc>https://example.com/de/about</loc><xhtml:link rel="alternate" hreflang="en" href="https://example.com/about"/>',
    );
    expect(body).not.toContain("/de/login");
  });

  test("/api/me answers a signed-in visitor", async () => {
    const response = await site.handle(post("/login", ADA));
    const me = await site.handle(
      new Request("http://localhost/api/me", { headers: { cookie: sessionCookie(response) } }),
    );
    expect(await me.json()).toEqual({ name: "Ada Lovelace" });
  });
});

describe("the drop-in app keeps its own routes", () => {
  test("its JSON API answers next to the pages", async () => {
    const answer = await ask(dropin, "/api/users");
    expect(answer.status).toBe(200);
    expect(answer.type).toStartWith("application/json");
    expect(JSON.parse(answer.body)).toHaveLength(2);
    expect((await ask(site, "/api/users")).status).toBe(404);
  });
});

interface App {
  handle(request: Request): Promise<Response>;
}

const APPS: readonly (readonly [string, App])[] = [
  ["the fresh project", site],
  ["the drop-in app", dropin],
];

/** A form post from a page of the site itself, as a browser sends it. */
function post(path: string, fields: Record<string, string> = {}, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin: "http://localhost",
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body: new URLSearchParams(fields),
  });
}

/** The `name=value` part of the session cookie a response sets, for the next request's `Cookie` header. */
function sessionCookie(response: Response): string {
  const cookie = response.headers.getSetCookie().find((line) => line.startsWith("whippet_session="));
  if (cookie === undefined) throw new Error("The response sets no session cookie.");
  return cookie.split(";")[0] ?? "";
}

async function page(app: App, path: string, cookie: string): Promise<{ status: number; body: string }> {
  const response = await app.handle(new Request(`http://localhost${path}`, { headers: { cookie } }));
  return { status: response.status, body: await response.text() };
}

describe.each(APPS)("choosing a language in %s", (_name, app) => {
  test("sends / to German for a German browser, but not a crawler", async () => {
    const german = await app.handle(
      new Request("http://localhost/", { headers: { "accept-language": "de-DE,de;q=0.9" } }),
    );
    expect(german.status).toBe(302);
    expect(german.headers.get("location")).toBe("/de");
    expect(german.headers.get("vary")).toBe("Accept-Language, Cookie");
    const crawler = await app.handle(
      new Request("http://localhost/", { headers: { "accept-language": "de", "user-agent": "Googlebot/2.1" } }),
    );
    expect(crawler.status).toBe(200);
  });

  test("remembers a switch to English over the browser's German", async () => {
    const headers = { referer: "http://localhost/de/about", "accept-language": "de" };
    const switched = await app.handle(new Request("http://localhost/about", { headers }));
    const cookie = switched.headers.getSetCookie()[0] ?? "";
    expect(cookie).toBe("whippet_locale=en; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly");
    const home = await app.handle(
      new Request("http://localhost/", { headers: { cookie: cookie.split(";")[0] ?? "", "accept-language": "de" } }),
    );
    expect(home.status).toBe(200);
  });
});

const ADA = { email: "ada@example.com", password: "demo-password" };

describe.each(APPS)("signing in to %s", (_name, app) => {
  test("the right password starts a session; the account page then shows the visitor", async () => {
    const response = await app.handle(post("/login", ADA));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/users/me");
    expect(response.headers.getSetCookie()[0]).toMatch(
      /^whippet_session=v1\.[\w-]+; Max-Age=28800; Path=\/; HttpOnly; SameSite=Lax$/,
    );

    const account = await page(app, "/users/me", sessionCookie(response));
    expect(account.status).toBe(200);
    expect(account.body).toContain("<p>Signed in as Ada Lovelace.</p>");
    expect(account.body).toContain("<h1>Ada Lovelace</h1>");
  });

  test.each([
    ["a wrong password", { email: ADA.email, password: "nope" }],
    ["an unknown address", { email: "nobody@example.com", password: ADA.password }],
  ])("%s sends the visitor back to the form with one message, without a session", async (_case, fields) => {
    const response = await app.handle(post("/login", fields));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/login");
    expect(response.headers.getSetCookie().some((line) => line.startsWith("whippet_session="))).toBe(false);
    // The message and the typed address come back once, through the form cookie (decision 0452).
    const form = response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    const page = await (await app.handle(new Request("http://localhost/login", { headers: { cookie: form } }))).text();
    expect(page).toContain('<p class="auth-error" role="alert">Wrong email or password.</p>');
  });

  test("signing out removes the cookie", async () => {
    const cookie = sessionCookie(await app.handle(post("/login", ADA)));
    const response = await app.handle(post("/logout", {}, { cookie }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.getSetCookie()[0]).toStartWith("whippet_session=; Max-Age=0;");
  });

  test.each(["cross-site", "same-site"])("a %s form post is refused before it reaches the handler", async (site) => {
    const response = await app.handle(post("/login", ADA, { origin: "https://evil.example", "sec-fetch-site": site }));
    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  test("a post from another origin is refused without Sec-Fetch-Site too", async () => {
    const request = post("/logout", {}, { origin: "https://evil.example" });
    request.headers.delete("sec-fetch-site");
    expect((await app.handle(request)).status).toBe(403);
  });

  test("ten tries per address every 15 minutes, then 429", async () => {
    const tries = { email: "flood@example.com", password: "guess" };
    for (let i = 0; i < 10; i += 1) expect((await app.handle(post("/login", tries))).status).toBe(303);
    const response = await app.handle(post("/login", tries));
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("both apps answer sign-in the same way", () => {
  test("same status, location and cookie flags; a session from one is valid in the other", async () => {
    const [fresh, existing] = await Promise.all([site.handle(post("/login", ADA)), dropin.handle(post("/login", ADA))]);
    // The cookie values differ (a random IV each), the rest must not.
    const shape = (response: Response) => ({
      status: response.status,
      location: response.headers.get("location"),
      cookie: response.headers.getSetCookie().map((line) => line.replace(/=[^;]*/, "=…")),
    });
    expect(shape(existing)).toEqual(shape(fresh));
    expect((await page(dropin, "/users/me", sessionCookie(fresh))).body).toContain("<h1>Ada Lovelace</h1>");
    expect((await page(site, "/users/me", sessionCookie(existing))).body).toContain("<h1>Ada Lovelace</h1>");
  });
});
