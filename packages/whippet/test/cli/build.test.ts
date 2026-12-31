/**
 * `whippet build` and `whippet start`: bundles a temp project with the fake framework core, then runs the bundle in
 * a child process and requests pages from it.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { bundledFiles, runBuild, serverEntrySource } from "../../src/cli/build";
import { CLI, FAKE_FRAMEWORK, removeProject, tempProject } from "./helpers";

const roots: string[] = [];
const project = (files: Record<string, string>): string => {
  const root = tempProject(files);
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

const SITE = {
  "app/pages/index.whip": "p Built page",
  "app/components/Unused.whip": "p Unused",
  "app/server.ts": 'export default (app) => app.get("/api", () => "extended");\n',
  "whippet.config.ts": 'export default { title: "Site" };\n',
  "public/style.css": "p { color: red }\n",
};

/** Starts `command` and resolves the address it prints once it listens; the caller kills the process. */
async function listening(command: string[], cwd: string, env: Record<string, string> = {}) {
  const proc = Bun.spawn(command, {
    cwd,
    env: { ...Bun.env, PORT: "0", HOST: "127.0.0.1", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = proc.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let out = "";
  for (;;) {
    const match = /listening on (http:\/\/\S+)/.exec(out);
    if (match?.[1] !== undefined) return { proc, url: match[1] };
    const { value, done } = await reader.read();
    if (done) throw new Error(`exited without listening:\n${out}\n${await new Response(proc.stderr).text()}`);
    out += value;
  }
}

describe("bundledFiles", () => {
  test("lists templates, the config and app/server.ts", async () => {
    expect(await bundledFiles(project(SITE))).toEqual([
      "app/components/Unused.whip",
      "app/pages/index.whip",
      "whippet.config.ts",
      "app/server.ts",
    ]);
    expect(await bundledFiles(project({ "whippet.config.js": "" }))).toEqual(["whippet.config.js"]);
  });

  test("leaves out templates outside app/ and the pages folder (decision 0280)", async () => {
    const root = project({
      "app/pages/index.whip": "p Page",
      "samples/errors/Broken.whip": "p(class=)",
      "test/fixtures/Fixture.whip": "p Fixture",
      "site/pages/about.whip": "p About",
    });
    expect(await bundledFiles(root)).toEqual(["app/pages/index.whip"]);
    expect(await bundledFiles(root, "app/content", "site/pages")).toEqual([
      "app/pages/index.whip",
      "site/pages/about.whip",
    ]);
  });
});

describe("serverEntrySource", () => {
  test("imports every file and passes them by project path", () => {
    const source = serverEntrySource("/site", ["app/pages/index.whip"]);
    expect(source).toContain('import * as m0 from "/site/app/pages/index.whip";');
    expect(source).toContain('"app/pages/index.whip": m0,');
    expect(source).toContain("root: import.meta.dir");
    expect(source).not.toContain("framework");
  });
});

describe("whippet build", () => {
  test("writes the helper scripts the pages use, so production never bundles them (decision 0594)", async () => {
    const root = project({
      ...SITE,
      "app/pages/index.whip": 'button(type="button" data-shortcut="mod+k") Search',
      "app/content/notes/contact.md": '# Contact\n\n<form method="post" data-autosave="contact"></form>\n',
      "whippet.config.ts": "export default { toasts: true };\n",
    });
    expect(await runBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error: () => undefined })).toBe(0);
    const dist = join(root, "dist", "_whippet");
    expect(readFileSync(join(dist, "ui", "toasts.js"), "utf8")).toContain("data-w-toasts");
    expect(readFileSync(join(dist, "ui", "shortcuts.js"), "utf8")).toContain("data-w-shortcuts");
    // The plain form in a Markdown file asks for the app helpers script, without any live component.
    expect(existsSync(join(dist, "helpers.js"))).toBe(true);
    expect(existsSync(join(dist, "runtime.js"))).toBe(false);
  });

  test("writes no helper scripts for an app that uses none", async () => {
    const root = project(SITE);
    expect(await runBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error: () => undefined })).toBe(0);
    expect(existsSync(join(root, "dist", "_whippet", "ui"))).toBe(false);
    expect(existsSync(join(root, "dist", "_whippet", "helpers.js"))).toBe(false);
  });

  test("bundles the project into dist/ and the bundle serves it in production mode", async () => {
    const root = project(SITE);
    const log: string[] = [];
    const code = await runBuild({
      root,
      framework: FAKE_FRAMEWORK,
      log: (t) => log.push(t),
      error: (t) => log.push(t),
    });
    expect(code).toBe(0);
    const dist = join(root, "dist");
    expect(existsSync(join(dist, "server.js"))).toBe(true);
    expect(readFileSync(join(dist, "public", "style.css"), "utf8")).toBe(SITE["public/style.css"]);
    expect(readFileSync(join(dist, "app", "pages", "index.whip"), "utf8")).toBe("p Built page");
    expect(readFileSync(join(dist, "app", "server.ts"), "utf8")).toContain("is compiled into server.js");
    expect(log.join("\n")).toContain("4 files bundled into dist/server.js");

    const { proc, url } = await listening([process.execPath, join(dist, "server.js")], root, { NODE_ENV: "" });
    try {
      expect(await (await fetch(url)).text()).toBe("<p>Built page</p>");
      expect(await (await fetch(`${url}api`)).text()).toBe("extended");
      expect(await (await fetch(`${url}data.json`)).json()).toEqual({ dev: false, title: "Site", env: "production" });
    } finally {
      proc.kill();
      await proc.exited;
    }
  });

  test("whippet start serves the build", async () => {
    const root = project(SITE);
    expect(await runBuild({ root, framework: FAKE_FRAMEWORK, log: () => undefined, error: () => undefined })).toBe(0);
    const { proc, url } = await listening([process.execPath, CLI, "start", "--port", "0"], root);
    try {
      expect(await (await fetch(url)).text()).toBe("<p>Built page</p>");
    } finally {
      proc.kill();
      await proc.exited;
    }
  });

  test("fails with code frames and keeps the previous build when a template does not compile", async () => {
    const root = project({ ...SITE, "app/pages/index.whip": 'p(class=) <b title="x">', "dist/server.js": "previous" });
    const errors: string[] = [];
    const code = await runBuild({
      root,
      framework: FAKE_FRAMEWORK,
      log: () => undefined,
      error: (t) => errors.push(t),
    });
    expect(code).toBe(1);
    const text = errors.join("\n");
    expect(text).toContain("error WHIP2004");
    expect(text).toContain(' 1 | p(class=) <b title="x">');
    expect(text).toContain("whippet build: failed");
    expect(readFileSync(join(root, "dist", "server.js"), "utf8")).toBe("previous");
    expect(existsSync(join(root, ".dist-build"))).toBe(false);
  });
});
