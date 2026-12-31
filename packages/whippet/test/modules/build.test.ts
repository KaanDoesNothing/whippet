/**
 * `whippet build` with a base layer and a module (decision 0437): layer and module files go into the bundle under
 * `.whippet/`, and the built server finds them without the original folders.
 */
import { afterAll, expect, test } from "bun:test";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { runBuild } from "../../src/cli/build";
import { builtFiles, builtSource, writeBuiltProject } from "../../src/modules/build";
import { removeProject, tempProject } from "../cli/helpers";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) removeProject(root);
});

const LAYOUT = "@doctype\nhtml\n  head\n    @whippetHead\n  body\n    @children\n";

const ANALYTICS = `export default Object.assign(() => ({}), {
  meta: { name: "analytics" },
  setup(_options, whippet) {
    whippet.addHead({ script: [{ src: "/analytics.js", defer: true }] });
    whippet.addApiRoute({ path: "/api/beacon", file: import.meta.dir + "/beacon.ts" });
    whippet.addPagesDir(import.meta.dir + "/pages");
    whippet.addPublicDir(import.meta.dir + "/public");
    whippet.hook("build:before", ({ root }) => Bun.write(root + "/hook-before.txt", "before"));
    whippet.hook("build:done", ({ outdir }) => Bun.write(outdir + "/hook-done.txt", "done"));
  },
});
`;

/** Starts the built server and resolves its address once it listens. */
async function listening(file: string, cwd: string) {
  const proc = Bun.spawn([process.execPath, file], {
    cwd,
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

test("a layered project with a module builds and serves without its layer folder", async () => {
  const root = tempProject({
    "base/whippet.config.ts":
      'export default { api: ["app/api", { path: "/api/extra", file: "extra/x.ts" }], head: { meta: [{ name: "from", content: "base" }] } };\n',
    "base/app/pages/_layout.whip": LAYOUT,
    "base/app/pages/index.whip": "p base home",
    "base/app/pages/about.whip": "p base about",
    "base/app/api/hello.ts": "export const GET = () => ({ from: 'base' });\n",
    "base/extra/x.ts": "export const GET = () => ({ extra: true });\n",
    "base/public/base.txt": "from base",
    "site/whippet.config.ts": `export default { secret: ${JSON.stringify("s".repeat(32))}, extends: "../base", modules: ["./modules/analytics.ts"] };\n`,
    "site/modules/analytics.ts": ANALYTICS,
    "site/modules/beacon.ts": "export const GET = () => ({ beacon: true });\n",
    "site/modules/pages/stats.whip": "p module stats",
    "site/modules/public/analytics.js": "console.log(1);\n",
    "site/app/pages/about.whip": "p site about",
  });
  roots.push(root);
  const site = join(root, "site");
  const errors: string[] = [];
  const code = await runBuild({ root: site, log: () => undefined, error: (text) => void errors.push(text) });
  expect(errors).toEqual([]);
  expect(code).toBe(0);
  expect(readFileSync(join(site, "hook-before.txt"), "utf8")).toBe("before");
  expect(existsSync(join(site, "dist/hook-done.txt"))).toBe(true);
  expect(existsSync(join(site, "dist/.whippet/layers/0/app/pages/index.whip"))).toBe(true);
  expect(existsSync(join(site, "dist/.whippet/layers/0/public/base.txt"))).toBe(true);
  expect(builtSource(site, ".whippet/layers/0/app/pages/index.whip")).toBe(join(root, "base/app/pages/index.whip"));
  expect((await builtFiles(site, () => Promise.resolve([]))).size).toBeGreaterThan(0);

  // The layer folder is gone; the build must not need it.
  renameSync(join(root, "base"), join(root, "base-moved"));
  const { proc, url } = await listening(join(site, "dist/server.js"), site);
  try {
    const get = (path: string) => fetch(new URL(path, url));
    const home = await (await get("/")).text();
    expect(home).toContain("base home");
    expect(home).toContain('<meta name="from" content="base">');
    expect(home).toContain('<script src="/analytics.js" defer></script>');
    expect(await (await get("/about")).text()).toContain("site about");
    expect(await (await get("/stats")).text()).toContain("module stats");
    expect(await (await get("/base.txt")).text()).toBe("from base");
    expect(await (await get("/analytics.js")).text()).toContain("console.log");
    expect(await (await get("/api/hello")).json()).toEqual({ from: "base" });
    expect(await (await get("/api/extra")).json()).toEqual({ extra: true });
    expect(await (await get("/api/beacon")).json()).toEqual({ beacon: true });
  } finally {
    proc.kill();
    await proc.exited;
  }
}, 60_000);

test("a project without layers or modules writes no manifests", async () => {
  const root = tempProject({ "app/pages/index.whip": "p x" });
  roots.push(root);
  await writeBuiltProject(root, join(root, "stage"));
  expect(existsSync(join(root, "stage"))).toBe(false);
  expect(builtSource(root, "a.ts")).toBe(join(root, "a.ts"));
  expect((await builtFiles(root, () => Promise.resolve([]))).size).toBe(0);
});
