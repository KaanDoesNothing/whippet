/**
 * Security headers on everything the built server sends (decision 0785): prerendered pages carry the same headers,
 * policy and route rule headers as rendered ones, and so do 404 and error pages, public files, assets and health.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { runBuild } from "../../src/cli/build";
import { removeProject } from "../cli/helpers";
import { SITE, siteProject } from "./project";

const POLICY = "default-src 'self'; object-src 'none'; frame-ancestors 'self'";
const HTML_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "cross-origin-opener-policy": "same-origin",
  "content-security-policy": POLICY,
};

// The site's config with a policy, a route rule, health checks and a page left out of prerendering that fails.
const CONFIG = (SITE["whippet.config.ts"] ?? "")
  .replace(
    "export default {",
    `export default {
  health: true,
  securityHeaders: { contentSecurityPolicy: { directives: { "default-src": ["'self'"], "object-src": ["'none'"] } } },
  routeRules: { "/about": { headers: { "x-section": "about" } } },`,
  )
  .replace('exclude: ["/secret"]', 'exclude: ["/secret", "/boom"]');

// The site's layout inside a document with `@whippetHead`, so the styled page links its extracted stylesheet.
const SITE_LAYOUT = (SITE["app/pages/_layout.whip"] ?? "").split("\n");
const MAIN = SITE_LAYOUT.findIndex((line) => line.startsWith("main("));
const LAYOUT = [
  ...SITE_LAYOUT.slice(0, MAIN),
  "@doctype",
  "html",
  "  head",
  "    @whippetHead",
  "  body",
  ...SITE_LAYOUT.slice(MAIN).map((line) => (line === "" ? line : `    ${line}`)),
].join("\n");

let root = "";
let proc: Subprocess<"ignore", "pipe", "pipe"> | null = null;
let url = "";

beforeAll(async () => {
  // Inside the repository, so the bundle finds the packages it leaves external (oxc-parser).
  root = siteProject(
    {
      "whippet.config.ts": CONFIG,
      "app/pages/_layout.whip": LAYOUT,
      "app/pages/boom.whip": '@route\n  load x = (() => { throw new Error("boom"); })()\n\np {x}\n',
      "app/pages/styled.whip": "@style\n  p { color: red; }\n\np styled\n",
      "public/hello.html": "<p>hello</p>",
      "public/plain.css": "p { color: red; }",
      "public/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
    },
    true,
  );
  const errors: string[] = [];
  const code = await runBuild({ root, prerender: true, log: () => undefined, error: (t) => errors.push(t) });
  if (code !== 0) throw new Error(errors.join("\n"));
  proc = Bun.spawn([process.execPath, join(root, "dist", "server.js")], {
    cwd: root,
    env: { ...Bun.env, PORT: "0", HOST: "127.0.0.1", NODE_ENV: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = proc.stdout.pipeThrough(new TextDecoderStream()).getReader();
  let out = "";
  for (;;) {
    const match = /listening on (http:\/\/\S+)/.exec(out);
    if (match?.[1] !== undefined) {
      url = match[1];
      break;
    }
    const { value, done } = await reader.read();
    if (done) throw new Error(`exited without listening:\n${out}\n${await new Response(proc.stderr).text()}`);
    out += value;
  }
}, 120_000);

afterAll(async () => {
  if (proc !== null) {
    proc.kill();
    await proc.exited;
  }
  if (root !== "") removeProject(root);
});

async function get(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${url}${path.replace(/^\//, "")}`, { redirect: "manual", ...init });
  await response.arrayBuffer();
  return response;
}

function expectHeaders(response: Response, expected: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(expected))
    expect([name, response.headers.get(name)]).toEqual([name, value]);
}

describe("the built server's headers", () => {
  test("a prerendered page has the same security headers as the rendered page", async () => {
    // Proof the file was answered, not the route: prerendered pages revalidate with an ETag.
    const prerendered = await get("/about");
    expect(prerendered.status).toBe(200);
    expect(prerendered.headers.get("etag")).not.toBeNull();
    const rendered = await get("/about?from=test");
    expect(rendered.headers.get("etag")).toBeNull();
    expectHeaders(prerendered, { ...HTML_HEADERS, "x-section": "about" });
    expectHeaders(rendered, { ...HTML_HEADERS, "x-section": "about" });
    expectHeaders(await get("/"), HTML_HEADERS);
    expectHeaders(await get("/blog/first"), HTML_HEADERS);
    expect((await get("/blog/first")).headers.get("x-section")).toBeNull();
  });

  test("so do a revalidated prerendered page and a HEAD request", async () => {
    const first = await get("/");
    const etag = first.headers.get("etag") ?? "";
    const revalidated = await get("/", { headers: { "if-none-match": etag } });
    expect(revalidated.status).toBe(304);
    expectHeaders(revalidated, HTML_HEADERS);
    expectHeaders(await get("/", { method: "HEAD" }), HTML_HEADERS);
  });

  test("a 404 and an error page", async () => {
    const missing = await get("/nowhere");
    expect(missing.status).toBe(404);
    expectHeaders(missing, HTML_HEADERS);
    const failed = await get("/boom");
    expect(failed.status).toBe(500);
    expectHeaders(failed, HTML_HEADERS);
  });

  test("public files, assets and health", async () => {
    const html = await get("/hello.html");
    expect(html.status).toBe(200);
    expectHeaders(html, HTML_HEADERS);
    expectHeaders(await get("/plain.css"), { "x-content-type-options": "nosniff" });
    // An SVG keeps its own sandbox policy (decision 0373).
    expectHeaders(await get("/logo.svg"), {
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
    });
    const home = readFileSync(join(root, "dist", "public", "styled", "index.html"), "utf8");
    const stylesheet = /href="(\/_whippet\/styles\/[^"]+)"/.exec(home)?.[1] ?? "";
    expect(stylesheet).not.toBe("");
    const css = await get(stylesheet);
    expect(css.status).toBe(200);
    expectHeaders(css, { "x-content-type-options": "nosniff" });
    const health = await get("/_whippet/health");
    expect(health.status).toBe(200);
    expectHeaders(health, { "x-content-type-options": "nosniff" });
  });
});
