/**
 * The `whippet` bin with the real framework core: `dev`, `build` and `start` on a temp project, each in a child
 * process that is killed in `finally`.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DEV_SCRIPT_TAG } from "../../src/cli/dev-client";
import { CLI, removeProject, tempProject, until, writeFiles } from "./helpers";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

// Written without imports: a temp folder cannot resolve `whippet-lang`, and the config needs nothing from it.
const SITE = {
  "whippet.config.ts": `export default { secret: "${"s".repeat(32)}" };\n`,
  "app/pages/_layout.whip": "html\n  body\n    @children\n",
  "app/pages/index.whip": "p Home\n",
  "app/pages/about.whip": "p About\n",
  "app/server.ts": 'export default (app) => app.get("/api/health", () => ({ ok: true }));\n',
  "public/robots.txt": "User-agent: *\n",
};

/** Runs the bin and resolves the first `http://` address it prints. */
async function serve(args: string[], cwd: string) {
  const proc = Bun.spawn([process.execPath, CLI, ...args], {
    cwd,
    env: { ...Bun.env, HOST: "127.0.0.1", NODE_ENV: "" },
    stdout: "pipe",
    stderr: "inherit",
  });
  const reader = proc.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let out = "";
  for (;;) {
    const match = /(http:\/\/[^\s/]+\/)/.exec(out);
    if (match?.[1] !== undefined) return { proc, url: match[1] };
    const { value, done } = await reader.read();
    if (done) throw new Error(`exited without serving:\n${out}`);
    out += value;
  }
}

describe("whippet dev (bin)", () => {
  test("serves pages, layouts, server.ts and public/, and picks up an edit", async () => {
    const root = tempProject(SITE);
    roots.push(root);
    const { proc, url } = await serve(["dev", "--port", "0", "--root", root], process.cwd());
    try {
      const home = await (await fetch(url, { headers: { accept: "text/html" } })).text();
      expect(home).toBe(`<html><body><p>Home</p>${DEV_SCRIPT_TAG}</body></html>`);
      expect(await (await fetch(`${url}about`)).text()).toContain("<p>About</p>");
      expect(await (await fetch(`${url}api/health`)).json()).toEqual({ ok: true });
      expect(await (await fetch(`${url}robots.txt`)).text()).toBe("User-agent: *\n");
      writeFiles(root, { "app/pages/index.whip": "p Edited\n" });
      await until(async () => (await (await fetch(url)).text()).includes("<p>Edited</p>"), 15_000);
    } finally {
      proc.kill();
      await proc.exited;
    }
  });
});

describe("whippet build and start (bin)", () => {
  test("build writes dist/ and start serves it in production mode", async () => {
    const root = tempProject(SITE);
    roots.push(root);
    const build = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: root, stdout: "pipe", stderr: "pipe" });
    expect(build.stderr.toString()).toBe("");
    expect(build.exitCode).toBe(0);
    expect(existsSync(join(root, "dist", "server.js"))).toBe(true);

    const { proc, url } = await serve(["start", "--port", "0"], root);
    try {
      expect(await (await fetch(url)).text()).toBe("<html><body><p>Home</p></body></html>");
      expect(await (await fetch(`${url}about`)).text()).toContain("<p>About</p>");
      expect(await (await fetch(`${url}api/health`)).json()).toEqual({ ok: true });
      expect(await (await fetch(`${url}robots.txt`)).text()).toBe("User-agent: *\n");
      expect((await fetch(`${url}missing`)).status).toBe(404);
    } finally {
      proc.kill();
      await proc.exited;
    }
  });

  test("start --workers runs supervised workers; they stop when the supervisor goes away (decision 0700)", async () => {
    const root = tempProject(SITE);
    roots.push(root);
    const build = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: root, stdout: "pipe", stderr: "pipe" });
    expect(build.exitCode).toBe(0);
    const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
    const port = String(probe.port);
    await probe.stop(true);
    const { proc, url } = await serve(["start", "--workers", "2", "--port", port], root);
    try {
      expect(url).toBe(`http://127.0.0.1:${port}/`);
      expect(await (await fetch(url)).text()).toBe("<html><body><p>Home</p></body></html>");
    } finally {
      proc.kill();
      await proc.exited;
    }
    // The workers lose their channel to the supervisor and stop by themselves.
    await until(() =>
      fetch(url).then(
        () => false,
        () => true,
      ),
    );
  }, 60_000);

  test("build exits with 1 and code frames when a page does not compile", () => {
    const root = tempProject({ ...SITE, "app/pages/about.whip": "p(class=) About\n" });
    roots.push(root);
    const build = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: root, stdout: "pipe", stderr: "pipe" });
    expect(build.exitCode).toBe(1);
    const text = build.stderr.toString();
    expect(text).toContain("error WHIP2004");
    expect(text).toContain("--> app/pages/about.whip:1:3");
    expect(existsSync(join(root, "dist"))).toBe(false);
  });
});
