/**
 * Each template, generated the way a user would (`create-whippet <folder> --template <name> --local ...`) into the
 * OS temp folder, installed from Bun's cache, then `whippet check`, `whippet build` and `whippet start`, with real
 * requests against the built server (decision 0224). Processes are always killed and folders removed.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli";

const WHIPPET = join(import.meta.dir, "..", "..", "whippet");
const scratch = mkdtempSync(join(tmpdir(), "create-whippet-e2e-"));
afterAll(async () => {
  // Three installed projects take a while to delete on Windows, and a just-stopped server can hold a file for a
  // moment. A leftover temp folder is harmless, so a failure here does not fail the tests.
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
}, 60_000);

/** Generates a project without installing it, as `bunx create-whippet` does with `--no-install`. */
async function create(folder: string, ...flags: string[]): Promise<string> {
  const errors: string[] = [];
  const code = await main([folder, "--local", WHIPPET, "--no-install", ...flags], {
    cwd: scratch,
    ask: null,
    stdout: () => undefined,
    stderr: (text) => errors.push(text),
    run: () => Promise.resolve(0),
  });
  expect(errors).toEqual([]);
  expect(code).toBe(0);
  return join(scratch, folder);
}

/** Runs a command to completion and fails with its output when it does not exit with 0. */
async function sh(cwd: string, ...command: string[]): Promise<string> {
  // NO_COLOR keeps the output plain for the assertions; the project's .env is loaded by Bun from `cwd`.
  const child = Bun.spawn([process.execPath, ...command], {
    cwd,
    env: { ...process.env, NO_COLOR: "1" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`${command.join(" ")} exited with ${String(code)}\n${out}\n${err}`);
  return out + err;
}

/** Installs from Bun's cache: the workspace has installed every package these projects use. */
const install = (root: string) => sh(root, "install", "--prefer-offline", "--no-progress");

function freePort(): number {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = probe.port;
  void probe.stop(true);
  if (port === undefined) throw new Error("No free port.");
  return port;
}

/** Starts `whippet start` on a free port, runs `use` against it, and always kills the server. */
async function withServer(root: string, use: (origin: string) => Promise<void>): Promise<void> {
  const port = freePort();
  const server = Bun.spawn(
    [process.execPath, "node_modules/whippet-lang/src/cli.ts", "start", "--port", String(port)],
    { cwd: root, env: { ...process.env, HOST: "127.0.0.1" }, stdout: "pipe", stderr: "pipe" },
  );
  const origin = `http://127.0.0.1:${String(port)}`;
  try {
    for (let tries = 0; ; tries += 1) {
      try {
        await fetch(origin, { redirect: "manual" });
        break;
      } catch (error) {
        if (tries === 100 || server.exitCode !== null) {
          throw new Error(`whippet start did not answer: ${await new Response(server.stderr).text()}`, {
            cause: error,
          });
        }
        await Bun.sleep(100);
      }
    }
    await use(origin);
  } finally {
    server.kill();
    await server.exited;
  }
}

async function get(
  origin: string,
  path: string,
  cookie = "",
): Promise<{ status: number; body: string; location: string | null }> {
  const response = await fetch(origin + path, { redirect: "manual", headers: cookie === "" ? {} : { cookie } });
  return { status: response.status, body: await response.text(), location: response.headers.get("location") };
}

/** A form post from the site itself, as a browser sends it. */
function post(origin: string, path: string, fields: Record<string, string>, cookie = ""): Promise<Response> {
  return fetch(origin + path, {
    method: "POST",
    redirect: "manual",
    headers: { origin, "sec-fetch-site": "same-origin", ...(cookie === "" ? {} : { cookie }) },
    body: new URLSearchParams(fields),
  });
}

/** The `name=value` part of the session cookie a response sets. */
function sessionCookie(response: Response): string {
  const line = response.headers.getSetCookie().find((cookie) => cookie.includes("whippet_session="));
  if (line === undefined) throw new Error("No session cookie.");
  return line.split(";")[0] ?? "";
}

const TIMEOUT = 120_000;

describe("generated projects check, build and serve", () => {
  test.concurrent(
    "minimal",
    async () => {
      const root = await create("hello");
      await install(root);
      expect(await sh(root, "run", "check")).toContain("whippet check: no problems in 2 .whip files.");
      await sh(root, "run", "build");
      await withServer(root, async (origin) => {
        const home = await get(origin, "/");
        expect(home.status).toBe(200);
        expect(home.body).toStartWith('<!DOCTYPE html><html lang="en">');
        expect(home.body).toContain("<title>Hello from hello</title>");
        expect(home.body).toContain("<h1>Hello from hello</h1>");
        expect(home.body).toContain('<link rel="stylesheet" href="/_whippet/styles/');
        expect((await get(origin, "/nope")).status).toBe(404);
      });
    },
    TIMEOUT,
  );

  test.concurrent(
    "content, with Tailwind, prerendered",
    async () => {
      const root = await create("blog", "--template", "content", "--tailwind");
      await install(root);
      expect(await sh(root, "run", "check")).toContain("whippet check: no problems in 4 .whip files.");
      expect(await sh(root, "node_modules/whippet-lang/src/cli.ts", "build", "--prerender")).toContain(
        "whippet build: prerendered 5 pages",
      );
      const html = (path: string) => readFileSync(join(root, "dist", "public", path, "index.html"), "utf8");
      expect(html("blog")).toContain('<a href="/blog/hello-world">Hello, world</a>');
      expect(html("blog/writing-posts")).toContain('<h2 id="a-heading">A heading</h2>');
      const styles = join(root, "dist", "_whippet", "styles");
      const css = readdirSync(styles)
        .filter((file) => file.endsWith(".css"))
        .map((file) => readFileSync(join(styles, file), "utf8"));
      expect(css.some((text) => text.startsWith("/*! tailwindcss v4"))).toBe(true);

      await withServer(root, async (origin) => {
        const about = await get(origin, "/about");
        expect(about.status).toBe(200);
        expect(about.body).toContain("<title>About · blog</title>");
        expect(about.body).toContain('<meta name="description" content="What this site is and how it is built.">');
        const home = await get(origin, "/");
        expect(home.body).toContain("<h1>Welcome to blog</h1>");
        expect(home.body).toContain('<li><a href="/blog/writing-posts">Writing posts</a></li>');
        expect((await get(origin, "/blog/hello-world")).body).toContain("<h1>Hello, world</h1>");
        expect((await get(origin, "/blog/missing")).status).toBe(404);
      });
    },
    TIMEOUT,
  );

  test.concurrent(
    "app: sign up, a protected page, a form, and sign-out that ends the session in SQLite",
    async () => {
      const root = await create("notes", "--template", "app");
      await install(root);
      // Sign-up and sign-in are the accounts system's ready pages (decision 0569), not files of the project.
      expect(await sh(root, "run", "check")).toContain("whippet check: no problems in 3 .whip files.");
      await sh(root, "run", "build");
      await withServer(root, async (origin) => {
        const guarded = await get(origin, "/notes");
        expect(guarded.status).toBe(303);
        expect(guarded.location).toBe("/login");
        expect((await get(origin, "/signup")).body).toContain('<form method="post" action="/signup">');

        const ada = { name: "Ada", email: "Ada@Example.com", password: "correct-horse" };
        const signedUp = await post(origin, "/signup", ada);
        expect(signedUp.status).toBe(303);
        expect(signedUp.headers.get("location")).toBe("/notes");
        const cookie = sessionCookie(signedUp);
        expect((await post(origin, "/signup", ada)).headers.get("location")).toBe("/signup");

        expect((await post(origin, "/notes", { text: "<b>milk</b>" }, cookie)).status).toBe(303);
        const notes = await get(origin, "/notes", cookie);
        expect(notes.status).toBe(200);
        expect(notes.body).toContain("<h1>Notes of Ada</h1>");
        expect(notes.body).toContain(": &lt;b&gt;milk&lt;/b&gt;</li>");
        expect(notes.body).toContain("Sign out Ada");

        const wrong = await post(origin, "/login", { email: "ada@example.com", password: "nope-nope" });
        expect(wrong.headers.get("location")).toBe("/login");
        const signedIn = await post(origin, "/login", { email: "ada@example.com", password: "correct-horse" });
        expect(signedIn.headers.get("location")).toBe("/notes");

        expect((await post(origin, "/logout", {}, cookie)).status).toBe(303);
        // The row is gone from SQLite, so the old cookie no longer works.
        expect((await get(origin, "/notes", cookie)).status).toBe(303);
        expect((await get(origin, "/notes", sessionCookie(signedIn))).status).toBe(200);
      });
      expect(existsSync(join(root, "app.sqlite"))).toBe(true);
    },
    TIMEOUT,
  );
});
