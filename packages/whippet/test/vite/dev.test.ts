/**
 * `whippet dev` with `vite: true` (decision 0477): pages link the runtime and their client modules from Vite's dev
 * server, which the dev command runs and serves on the app's own origin.
 */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startDev, type DevServer } from "../../src/cli/dev";

setDefaultTimeout(60_000);

const repo = join(import.meta.dir, "..", "..", "..", "..");
// Inside examples/vite-app, whose node_modules has whippet-lang and elysia, as the todo example's folder has.
const root = join(repo, "examples", "vite-app", ".dev-todo");
let dev: DevServer;
let html = "";

beforeAll(async () => {
  await rm(root, { recursive: true, force: true });
  const todo = join(repo, "examples", "todo");
  await cp(todo, root, {
    recursive: true,
    filter: (path) => !/[\\/](?:node_modules|dist|\.whippet|test)(?:[\\/]|$)/.test(path.slice(todo.length)),
  });
  const config = join(root, "whippet.config.ts");
  await writeFile(config, (await readFile(config, "utf8")).replace("defineConfig({", "defineConfig({\n  vite: true,"));
  process.env.WHIPPET_SECRET ??= "vite-dev-secret-0123456789abcdef0123456789";
  dev = await startDev({ root, port: 0, hostname: "127.0.0.1", delay: 30, log: () => undefined });
  html = await (await fetch(new URL("/islands", dev.url))).text();
});

afterAll(async () => {
  await dev.close();
  await rm(root, { recursive: true, force: true });
});

test("pages link Vite's client, the runtime and the page's client modules from Vite", () => {
  expect(html).toContain('src="/_whippet/vite/@vite/client"');
  expect(html).toContain('src="/_whippet/runtime/vite.js"');
  expect(html).toMatch(/src="\/_whippet\/vite\/client\/page\.js\?m=[^"]*CartBadge/);
});

test("the runtime comes from Vite at the URL it reads its endpoint from", async () => {
  const response = await fetch(new URL("/_whippet/runtime/vite.js", dev.url));
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("javascript");
  expect(await response.text()).toContain("/_whippet/vite/");
});

test("a page module imports its templates' client modules and registers them with that runtime", async () => {
  const src = /src="(\/_whippet\/vite\/client\/page\.js\?[^"]*)"/.exec(html)?.[1]?.replaceAll("&amp;", "&") ?? "";
  const code = await (await fetch(new URL(src, dev.url))).text();
  expect(code).toContain("CartBadge.whip?import&whippet-client");
  expect(code).toContain("/_whippet/runtime/vite.js");
  expect(code).toContain('"app/components/CartBadge"');
  const module = /from "([^"]*CartBadge\.whip[^"]*)"/.exec(code)?.[1] ?? "";
  const client = await (await fetch(new URL(module, dev.url))).text();
  expect(client).toContain("stores");
});

test("a page module never names files outside the project", async () => {
  const code = await (
    await fetch(new URL("/_whippet/vite/client/page.js?m=x%3D..%2F..%2Fsecret.whip", dev.url))
  ).text();
  expect(code).not.toContain("secret.whip");
});
