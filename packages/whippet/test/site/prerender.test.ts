/**
 * `whippet build --prerender` on a content site (decision 0165): static pages, config routes and crawled links
 * are written to `dist/public`, `.md` files are bundled, and `whippet start` serves prerendered pages first.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bundledFiles, runBuild } from "../../src/cli/build";
import { removeProject } from "../cli/helpers";
import { siteProject } from "./project";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) removeProject(root);
});
const project = (extra: Record<string, string> = {}): string => {
  // Inside the repository, so the bundle finds the packages it leaves external (oxc-parser).
  const root = siteProject(extra, true);
  roots.push(root);
  return root;
};

async function build(root: string, prerender: boolean) {
  const log: string[] = [];
  const errors: string[] = [];
  const code = await runBuild({ root, prerender, log: (t) => log.push(t), error: (t) => errors.push(t) });
  return { code, log: log.join("\n"), errors: errors.join("\n") };
}

/** Starts the built server and resolves its address once it listens. */
async function start(root: string) {
  const proc = Bun.spawn([process.execPath, join(root, "dist", "server.js")], {
    cwd: root,
    env: { ...Bun.env, PORT: "0", HOST: "127.0.0.1", NODE_ENV: "" },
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

describe("whippet build with Markdown", () => {
  test("bundles .md files under app/ but not a README", async () => {
    const files = await bundledFiles(project());
    expect(files).toContain("app/pages/about.md");
    expect(files).toContain("app/content/blog/first.md");
    expect(files).not.toContain("README.md");
  });

  test("--prerender writes static pages, config routes and crawled links, and start serves them first", async () => {
    const root = project();
    const { code, log, errors } = await build(root, true);
    expect(errors).toContain("warning: /nowhere (linked from /about): answered 404");
    expect(code).toBe(0);
    expect(log).toContain("prerendered 5 pages");
    const page = (path: string): string =>
      join(root, "dist", "public", ...path.split("/").filter(Boolean), "index.html");
    for (const path of ["/", "/about", "/blog", "/blog/first", "/blog/second"])
      expect(existsSync(page(path))).toBe(true);
    expect(existsSync(page("/secret"))).toBe(false);
    const home = readFileSync(page("/"), "utf8");
    expect(home).toContain('<h1 class="title">Home</h1>');
    // The config's highlighter ran at build time.
    expect(home).toContain('<pre class="hl-ts">13</pre>');
    expect(readFileSync(page("/blog/first"), "utf8")).toContain("Hello from the first post.");
    expect(readFileSync(join(root, "dist", "app", "pages", "about.md"), "utf8")).toContain("title: About us");

    writeFileSync(page("/about"), "prerendered file");
    const { proc, url } = await start(root);
    try {
      expect(await (await fetch(`${url}about`)).text()).toBe("prerendered file");
      // A query string goes to the app, which may read it.
      expect(await (await fetch(`${url}about?x=1`)).text()).toContain("About us");
      expect((await fetch(`${url}secret`)).status).toBe(200);
    } finally {
      proc.kill();
      await proc.exited;
    }
  });

  test("without --prerender, only .md pages marked prerender: true are written", async () => {
    const root = project({
      "whippet.config.ts": 'export default { secret: "x".repeat(32) };\n',
      "app/pages/about.md": "---\ntitle: About\nprerender: true\n---\nHi\n",
      "app/pages/blog/index.whip": "p blog",
      "app/pages/blog/[slug].whip": "p post",
    });
    const { code } = await build(root, false);
    expect(code).toBe(0);
    expect(existsSync(join(root, "dist", "public", "about", "index.html"))).toBe(true);
    expect(existsSync(join(root, "dist", "public", "index.html"))).toBe(false);
  });

  test("a required page that fails stops the build", async () => {
    const root = project({ "app/pages/index.whip": "@route\n  load x = notFound()\n\np x" });
    const { code, errors } = await build(root, true);
    expect(code).toBe(1);
    expect(errors).toContain("error: /: answered 404");
    expect(errors).toContain("prerendering failed");
    expect(existsSync(join(root, "dist"))).toBe(false);
  });
});
