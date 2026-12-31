/**
 * The layers example (decision 0439): the base layer's layout, home page and robots.txt, the project's own about
 * page, and the analytics module's script and API route.
 */
import { expect, test } from "bun:test";
import { join } from "node:path";
import { createApp } from "whippet-lang/app";
import { loadConfig } from "whippet-lang/config";

const root = join(import.meta.dir, "..");

test("serves the base layer, the project's override and the module", async () => {
  Bun.env.WHIPPET_SECRET ??= "x".repeat(32);
  const app = await createApp(await loadConfig(root), { root });
  const get = (path: string, init?: RequestInit) => app.handle(new Request(`http://localhost${path}`, init));

  const home = await (await get("/")).text();
  expect(home).toContain("This page comes from the base layer");
  expect(home).toContain('<meta name="generator" content="Whippet layers example">');
  expect(home).toContain('<script src="/analytics.js" defer></script>');
  const about = await (await get("/about")).text();
  expect(about).toContain("About this project");
  expect(about).toContain('<nav aria-label="Main">');
  expect(await (await get("/robots.txt")).text()).toContain("User-agent");
  expect(await (await get("/analytics.js")).text()).toContain("sendBeacon");

  const post = await get("/api/views", {
    method: "POST",
    body: "/about",
    headers: { "content-type": "text/plain", origin: "http://localhost" },
  });
  expect(post.status).toBe(200);
  expect(await (await get("/api/views")).json()).toEqual({ "/about": 1 });
});
