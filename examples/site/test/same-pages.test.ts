/**
 * Milestone 3's acceptance check: the fresh project (`examples/site`, through `createApp` as `whippet dev` and
 * `whippet start` run it) and an existing Elysia app (`examples/dropin`, which mounts the same pages with
 * `app.use(whippet(...))`) answer the same requests with the same status, headers and HTML.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

// The config reads the secret from the environment, as a deployed site would.
Bun.env.WHIPPET_SECRET ??= "test-only-secret-of-at-least-32-bytes";

const root = join(import.meta.dir, "..");
const site = await createApp(await loadConfig(root), { root });
const { app: dropin } = await import("../../dropin/app");

interface Answer {
  readonly status: number;
  readonly type: string | null;
  readonly location: string | null;
  readonly body: string;
}

async function ask(app: { handle(request: Request): Promise<Response> }, path: string): Promise<Answer> {
  const response = await app.handle(new Request(`http://localhost${path}`));
  return {
    status: response.status,
    type: response.headers.get("content-type"),
    location: response.headers.get("location"),
    body: await response.text(),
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
  ["/no/such/page", 404, "<h1>Page not found</h1>"],
  ["/robots.txt", 200, "User-agent: *"],
  ["/%2e%2e/whippet.config.ts", 404, "<h1>Page not found</h1>"],
  ["/..%2fwhippet.config.ts", 404, "<h1>Page not found</h1>"],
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
