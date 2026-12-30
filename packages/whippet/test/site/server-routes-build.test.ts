/**
 * `whippet build` with server routes, middleware and `site.url` (decisions 0215 and 0216): the route modules are
 * bundled with placeholders, the built server answers them, and prerendering writes `sitemap.xml`.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundledFiles, runBuild } from "../../src/cli/build";
import { removeProject } from "../cli/helpers";
import { siteProject } from "./project";

const src = (path: string): string =>
  fileURLToPath(new URL(`../../src/${path}`, import.meta.url)).replaceAll("\\", "/");
const ELYSIA = Bun.resolveSync("elysia", import.meta.dir).replaceAll("\\", "/");

const EXTRA: Readonly<Record<string, string>> = {
  "whippet.config.ts": `export default {
  secret: "x".repeat(32),
  site: { url: "https://example.com", sitemap: { exclude: ["/secret"] } },
  prerender: { exclude: ["/secret"] },
};
`,
  "app/api/health.ts": `export const GET = () => ({ ok: true });\n`,
  "app/api/users/[id].ts": `import { t } from ${JSON.stringify(ELYSIA)};
import { defineRoute } from ${JSON.stringify(src("app.ts"))};

export const GET = defineRoute({ params: t.Object({ id: t.Integer() }), handler: ({ params }) => ({ id: params.id }) });
`,
  "app/middleware/headers.ts": `import { defineMiddleware } from ${JSON.stringify(src("app.ts"))};

export default defineMiddleware(({ headers }) => {
  headers.set("x-built", "yes");
});
`,
};

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) removeProject(root);
});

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

describe("whippet build with server routes", () => {
  test("bundles the route modules, writes sitemap.xml, and the built server answers them", async () => {
    // Inside the repository, so the bundle finds the packages it leaves external (oxc-parser).
    const root = siteProject(EXTRA, true);
    roots.push(root);
    const files = await bundledFiles(root);
    expect(files).toContain("app/api/health.ts");
    expect(files).toContain("app/middleware/headers.ts");

    const log: string[] = [];
    const errors: string[] = [];
    const code = await runBuild({ root, prerender: true, log: (t) => log.push(t), error: (t) => errors.push(t) });
    expect(errors.join("\n")).not.toContain("error:");
    expect(code).toBe(0);
    expect(log.join("\n")).toContain("wrote sitemap.xml");
    const sitemap = readFileSync(join(root, "dist", "public", "sitemap.xml"), "utf8");
    expect(sitemap).toContain("<loc>https://example.com/blog/first</loc>");
    expect(sitemap).not.toContain("secret");
    expect(existsSync(join(root, "dist", "app", "api", "health.ts"))).toBe(true);

    const { proc, url } = await start(root);
    try {
      const health = await fetch(`${url}api/health`);
      expect(await health.json()).toEqual({ ok: true });
      expect(health.headers.get("x-built")).toBe("yes");
      expect(await (await fetch(`${url}api/users/7`)).json()).toEqual({ id: 7 });
      expect((await fetch(`${url}sitemap.xml`)).headers.get("content-type")).toContain("xml");
    } finally {
      proc.kill();
      await proc.exited;
    }
  });
});
