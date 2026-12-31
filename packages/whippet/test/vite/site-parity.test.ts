/**
 * Vite as the asset pipeline (decision 0476): `whippet build` of `examples/site` with `vite: true` serves the same
 * HTML on every route as the `Bun.build` path, apart from content-hashed file names.
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { cp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runBuild } from "../../src/cli/build";

setDefaultTimeout(180_000);

const repo = join(import.meta.dir, "..", "..", "..", "..");
const site = join(repo, "examples", "site");
// Inside examples/vite-app, whose node_modules has whippet-lang and elysia, as the site's own folder has.
const host = join(repo, "examples", "vite-app");
const SECRET = "vite-parity-secret-0123456789abcdef0123456789";
const ROUTES = ["/", "/about", "/contact", "/login", "/users", "/users/1", "/users/me", "/de/about", "/nowhere"];

interface Built {
  readonly root: string;
  readonly url: string;
  readonly stop: () => Promise<unknown>;
}

async function copySite(name: string, vite: boolean): Promise<string> {
  const root = join(host, `.parity-${name}`);
  await rm(root, { recursive: true, force: true });
  await cp(site, root, {
    recursive: true,
    filter: (path) => !/[\\/](?:node_modules|dist|\.whippet|test)(?:[\\/]|$)/.test(path.slice(site.length)),
  });
  if (vite) {
    const config = join(root, "whippet.config.ts");
    await writeFile(
      config,
      (await readFile(config, "utf8")).replace("defineConfig({", "defineConfig({\n  vite: true,"),
    );
  }
  return root;
}

async function buildAndStart(name: string, vite: boolean): Promise<Built> {
  const root = await copySite(name, vite);
  const errors: string[] = [];
  const code = await runBuild({ root, log: () => undefined, error: (text) => errors.push(text) });
  expect(errors).toEqual([]);
  expect(code).toBe(0);
  const proc = Bun.spawn([process.execPath, join(root, "dist", "server.js")], {
    cwd: root,
    env: { ...Bun.env, PORT: "0", HOST: "127.0.0.1", NODE_ENV: "production", WHIPPET_SECRET: SECRET },
    stdout: "pipe",
    stderr: "inherit",
  });
  const reader = proc.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let out = "";
  for (;;) {
    const match = /listening on (http:\/\/\S+)/.exec(out);
    if (match?.[1] !== undefined)
      return {
        root,
        url: match[1].replace(/\/$/, ""),
        // Waits for the exit, so the folder is no longer in use when it is removed (Windows refuses until then).
        stop: () => {
          proc.kill();
          return proc.exited;
        },
      };
    const { value, done } = await reader.read();
    if (done) throw new Error(`the built ${name} server exited:\n${out}`);
    out += value;
  }
}

/** The page with hashed file names and per-response tokens replaced, so only real differences remain. */
const normalize = (html: string): string =>
  html
    // Every content-hashed file name: scripts, stylesheets, assets, generated Open Graph images.
    .replace(/[a-f0-9]{16}(\.[a-z0-9]+)/g, "HASH$1")
    .replace(/(name="_?(?:csrf|token|w-token)" value=")[^"]*"/gi, '$1TOKEN"')
    // A live component's snapshot is signed with a fresh id and build id per process.
    .replace(/(data-whippet=")[^"]*"/g, '$1SNAPSHOT"')
    .replace(/nonce="[^"]*"/g, 'nonce="NONCE"');

async function page(server: Built, path: string): Promise<string> {
  const response = await fetch(`${server.url}${path}`, { redirect: "manual" });
  return `${String(response.status)}\n${normalize(await response.text())}`;
}

/** Every file a build wrote under `_whippet/`, by kind and without its hash. */
async function scripts(root: string): Promise<string[]> {
  const dir = join(root, "dist", "_whippet");
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { recursive: true });
  return entries
    .filter((entry) => entry.endsWith(".js"))
    .map((entry) => entry.replaceAll("\\", "/").replace(/[a-f0-9]{16}/, "HASH"))
    .sort();
}

let bun: Built;
let vite: Built;

beforeAll(async () => {
  bun = await buildAndStart("bun", false);
  vite = await buildAndStart("vite", true);
});

afterAll(async () => {
  for (const server of [bun, vite]) {
    await server.stop();
    await rm(server.root, { recursive: true, force: true });
  }
});

test("every route renders the same HTML with both pipelines", async () => {
  for (const path of ROUTES) {
    const [fromVite, fromBun] = [await page(vite, path), await page(bun, path)];
    // The first difference with some context, as the whole page would be cut short in the report.
    let at = 0;
    while (at < fromBun.length && fromVite[at] === fromBun[at]) at++;
    const around = (text: string) => text.slice(Math.max(0, at - 80), at + 80);
    expect([path, around(fromVite)]).toEqual([path, around(fromBun)]);
  }
});

test("both builds serve the self-hosted font and draw the Open Graph image from files in dist (0630)", async () => {
  for (const server of [bun, vite]) {
    expect(existsSync(join(server.root, "dist", "app", "og", "inter-bold.ttf"))).toBe(true);
    expect(existsSync(join(server.root, "dist", "_whippet", "fonts.json"))).toBe(true);
    const html = await (await fetch(`${server.url}/about`)).text();
    expect(html).toMatch(/<link rel="stylesheet" href="\/_whippet\/fonts\/[a-f0-9]{16}\.css">/);
    const image = /<meta property="og:image" content="https?:\/\/[^/"]+(\/_whippet\/og\/[a-f0-9]{16}\.png)"/.exec(html);
    expect(image?.[1]).toBeDefined();
    const response = await fetch(`${server.url}${image?.[1] ?? ""}`);
    expect([response.status, response.headers.get("content-type")]).toEqual([200, "image/png"]);
  }
});

test("both builds write the same browser scripts, made by different bundlers", async () => {
  const names = await scripts(bun.root);
  expect(await scripts(vite.root)).toEqual(names);
  expect(names).toContain("runtime.js");
  const read = (root: string) => readFile(join(root, "dist", "_whippet", "runtime.js"), "utf8");
  // Different bundlers give different code for the same entry; Rolldown's output uses template literals.
  expect(await read(vite.root)).not.toBe(await read(bun.root));
});
