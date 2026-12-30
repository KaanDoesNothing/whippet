/**
 * End-to-end: the admin example's Login page, compiled by the Bun loader (root bunfig.toml preload) and served
 * through the Elysia plugin. This is milestone 1's acceptance test.
 *
 * The routes mirror `examples/admin/server.ts`. That file cannot be imported as a whole in milestone 1: it
 * listens on a port and imports live views (`@server`), which compile to a "milestone 3" error until then.
 */
import { describe, expect, test } from "bun:test";
import { Elysia, t } from "elysia";
import { whippet } from "../../src/elysia";
import type { Component, Context, UnknownProps } from "../../src/index";

const SECRET = "test-secret-".padEnd(64, "0");
// These tests read no Context field. The assertion keeps them type-checking whatever fields an application adds
// to Context in the same TypeScript program (examples/admin adds `user`).
const emptyContext = (): Context => Object.create(null) as Context;

// Exact expected output. Rules from the brief: line breaks between siblings produce no whitespace, `//` lines
// are not output, a bare attribute is written bare (decision 0002), void elements have no closing tag, and
// literal template text (`·`) passes through unchanged.
const HEAD =
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">` +
  `<meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<title>Log in · Admin</title><link rel="stylesheet" href="/admin.css"></head>` +
  `<body class="login"><form class="panel" method="post" action="/login"><h1>Log in</h1>`;
const FIELDS =
  `<label>Email<input name="email" type="email" autocomplete="username" required autofocus></label>` +
  `<label>Password<input name="password" type="password" autocomplete="current-password" required></label>` +
  `<button class="primary" type="submit">Log in</button></form></body></html>`;

async function loadLogin(): Promise<Component<UnknownProps>> {
  // Imported here rather than at the top, so a compile error fails these tests instead of the whole run.
  const module = await import("../../../../examples/admin/views/Login.whip");
  return module.default;
}

/** The two Login routes of examples/admin/server.ts, with a stand-in for the database check. */
async function loginApp() {
  const Login = await loadLogin();
  return new Elysia()
    .use(whippet({ secret: SECRET, context: emptyContext, identity: () => "guest", production: true }))
    .get("/login", ({ render }) => render(Login, { error: null }))
    .post(
      "/login",
      ({ body, redirect, render }) =>
        body.password === "right"
          ? redirect("/admin", 303)
          : render(Login, { error: "Wrong email or password." }, { status: 401 }),
      { body: t.Object({ email: t.String({ maxLength: 254 }), password: t.String({ maxLength: 200 }) }) },
    );
}

const form = (fields: Record<string, string>) =>
  new Request("http://localhost/login", { method: "POST", body: new URLSearchParams(fields) });

describe("admin example: Login.whip through Elysia", () => {
  test("the component id is its project-relative path", async () => {
    const Login = await loadLogin();
    expect(Login.name).toBe("Login");
    expect(Login.id).toBe("examples/admin/views/Login");
  });

  test("GET /login renders the sign-in form", async () => {
    const res = await (await loginApp()).handle(new Request("http://localhost/login"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await res.text()).toBe(HEAD + FIELDS);
  });

  test("wrong details render one generic error with status 401", async () => {
    const res = await (await loginApp()).handle(form({ email: "a@example.com", password: "wrong" }));
    expect(res.status).toBe(401);
    expect(await res.text()).toBe(HEAD + `<p class="error" role="alert">Wrong email or password.</p>` + FIELDS);
  });

  test("right details redirect to /admin with 303", async () => {
    const res = await (await loginApp()).handle(form({ email: "a@example.com", password: "right" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin");
  });

  test("the error prop is escaped as text", async () => {
    const Login = await loadLogin();
    const html = await Login.render({ error: `<img src=x onerror=alert(1)> & more` }, { context: emptyContext() });
    expect(html).toContain(`<p class="error" role="alert">&lt;img src=x onerror=alert(1)&gt; &amp; more</p>`);
    expect(html).not.toContain("<img");
  });
});
