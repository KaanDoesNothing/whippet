/**
 * `whippet build --static` (decision 0302) on a content-only project, and the refusals for projects that need a
 * server. The projects have no imports, so they work from the OS temp folder like the CLI end-to-end tests.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runServeCommand } from "../../src/cli/commands";
import { missingBrowserAssets, runStaticBuild, staticProblems, uncoveredPages } from "../../src/cli/static";
import { removeProject, tempProject } from "../cli/helpers";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

const CONTENT = {
  "whippet.config.ts": `export default { secret: "${"s".repeat(32)}", prerender: { routes: ["/notes/first"] } };\n`,
  "app/pages/_layout.whip": `@props
  page: { path: string }

@style global
  body { margin: 0 auto; max-width: 40rem; font-family: system-ui, sans-serif; color: #1f2328; }

@doctype
html(lang="en")
  head
    title Notes
    @whippetHead
  body
    a.here(href={page.path}) Here
    @children
`,
  "app/pages/index.whip": 'h1 Home\na(href="/about") About\n',
  "app/pages/about.whip": "h1 About\n",
  "app/pages/404.whip": "h1 Nothing here\n",
  "app/pages/notes/[slug].whip": "@route\n  params: t.Object({ slug: t.String() })\n\nh1 Note {params.slug}\n",
  "public/robots.txt": "User-agent: *\n",
};

async function build(files: Record<string, string>) {
  const root = tempProject(files);
  roots.push(root);
  const log: string[] = [];
  const errors: string[] = [];
  const code = await runStaticBuild({ root, log: (t) => log.push(t), error: (t) => errors.push(t) });
  return { root, code, log: log.join("\n"), errors: errors.join("\n") };
}

describe("staticProblems", () => {
  test("names every file that needs a server", async () => {
    const root = tempProject({ "app/components/Live.whip": "@server\n  state count = 0\n\np {count}\n" });
    roots.push(root);
    const problems = await staticProblems(root, [
      "app/server.ts",
      "app/api/users.ts",
      "app/middleware/lang.ts",
      "app/pages/admin/_middleware.ts",
      "app/components/Live.whip",
      "whippet.config.ts",
    ]);
    expect(problems).toEqual([
      "app/server.ts: adds routes, plugins or hooks that run on a server.",
      "app/api/users.ts: a server route answers requests at runtime (GET, POST, ...).",
      "app/middleware/lang.ts: middleware runs on every request.",
      "app/pages/admin/_middleware.ts: middleware runs on every request.",
      "app/components/Live.whip: a live component (@server) sends its actions to the server.",
    ]);
  });
});

describe("uncoveredPages", () => {
  test("lists pages with parameters of which no URL was prerendered", () => {
    const pages = [
      { path: "/", file: "/r/app/pages/index.whip" },
      { path: "/notes/:slug", file: "/r/app/pages/notes/[slug].whip" },
      { path: "/docs/*", file: "/r/app/pages/docs/[...rest].whip" },
    ];
    expect(uncoveredPages(pages, ["/", "/notes/a", "/docs/x/y"], "/r")).toEqual([]);
    expect(uncoveredPages(pages, ["/", "/notes", "/notes/a/b"], "/r")).toEqual([
      "app/pages/notes/[slug].whip (/notes/:slug)",
      "app/pages/docs/[...rest].whip (/docs/*)",
    ]);
  });
});

describe("whippet build --static", () => {
  test("writes only dist/public: pages, 404.html, public files and the stylesheets", async () => {
    const { root, code, log, errors } = await build(CONTENT);
    expect(errors).toBe("");
    expect(code).toBe(0);
    expect(log).toContain("wrote 404.html");
    expect(log).toContain("dist/public is a static site");
    const dist = join(root, "dist");
    expect(readdirSync(dist)).toEqual(["public"]);
    const file = (path: string): string => readFileSync(join(dist, "public", ...path.split("/")), "utf8");
    expect(file("index.html")).toContain("<h1>Home</h1>");
    expect(file("about/index.html")).toContain("<h1>About</h1>");
    expect(file("notes/first/index.html")).toContain("<h1>Note first</h1>");
    expect(file("404.html")).toContain("<h1>Nothing here</h1>");
    // Served at every missing address, it renders as the home page's, not for the path the build asked for.
    expect(file("404.html")).toContain('<a class="here" href="/">Here</a>');
    expect(file("404.html")).not.toContain("__whippet");
    // The security headers whippet start would send, for hosts that read `_headers` (decision 0785).
    expect(log).toContain("wrote _headers");
    expect(file("_headers")).toContain(
      "/*\n  x-content-type-options: nosniff\n  referrer-policy: strict-origin-when-cross-origin\n" +
        "  x-frame-options: SAMEORIGIN\n  cross-origin-opener-policy: same-origin\n",
    );
    expect(file("robots.txt")).toBe("User-agent: *\n");
    // Every stylesheet a page links is in the folder, at the URL it is linked from.
    const links = [...file("index.html").matchAll(/href="(\/_whippet\/styles\/[^"]+)"/g)].map((m) => m[1] ?? "");
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(existsSync(join(dist, "public", ...link.split("/").filter(Boolean)))).toBe(true);
    expect(existsSync(join(dist, "public", "_whippet", "styles", "manifest.json"))).toBe(false);
    // The staging folders are gone.
    expect(existsSync(join(root, ".whippet", "static"))).toBe(false);
  }, 60_000);

  test("writes the runtime and client bundle an island links, and a page without one links none", async () => {
    const { root, code, errors } = await build({
      ...CONTENT,
      "app/components/Toggle.whip":
        '@client\n  state open = false\n\nbutton(type="button" on:click={open = !open}) Toggle\np(show={open}) Open\n',
      "app/pages/about.whip": '@import Toggle from "../components/Toggle.whip"\n\nh1 About\nToggle()\n',
    });
    expect(errors).toBe("");
    expect(code).toBe(0);
    const publicDir = join(root, "dist", "public");
    const about = readFileSync(join(publicDir, "about", "index.html"), "utf8");
    const urls = [...about.matchAll(/(?:src|href)="(\/_whippet\/(?:runtime|client)\/[^"]+)"/g)].map((m) => m[1] ?? "");
    // The runtime script, its stylesheet and the page's client bundle, each at the URL the page links.
    expect(urls.length).toBe(3);
    for (const url of urls) expect(existsSync(join(publicDir, ...url.split("/").filter(Boolean)))).toBe(true);
    // The runtime's lazy chunks sit next to it, where its imports find them (decision 0612).
    const runtime = urls.find((url) => url.startsWith("/_whippet/runtime/") && url.endsWith(".js")) ?? "";
    const core = readFileSync(join(publicDir, ...runtime.split("/").filter(Boolean)), "utf8");
    const chunks = [...core.matchAll(/import\("\.\/([0-9a-f]{16}\.js)"\)/g)].map((m) => m[1] ?? "");
    expect(chunks.length).toBeGreaterThan(0);
    for (const chunk of chunks) expect(existsSync(join(publicDir, "_whippet", "runtime", chunk))).toBe(true);
    expect(readFileSync(join(publicDir, "index.html"), "utf8")).not.toContain("/_whippet/runtime/");
    expect(await missingBrowserAssets(publicDir, "/_whippet")).toEqual([]);
  }, 60_000);

  test("writes the toasts, shortcuts and helpers scripts the pages link (decision 0594)", async () => {
    const { root, code, errors } = await build({
      ...CONTENT,
      "whippet.config.ts": `export default { secret: "${"s".repeat(32)}", toasts: true, prerender: { routes: ["/notes/first"] } };\n`,
      "app/pages/about.whip":
        'h1 About\nbutton(type="button" data-shortcut="mod+k") Search\nform(method="post" data-autosave="about")\n',
    });
    expect(errors).toBe("");
    expect(code).toBe(0);
    const publicDir = join(root, "dist", "public");
    const about = readFileSync(join(publicDir, "about", "index.html"), "utf8");
    const urls = [...about.matchAll(/src="(\/_whippet\/(?:ui|helpers)\/[^"]+)"/g)].map((m) => m[1] ?? "");
    expect(urls.length).toBe(3);
    for (const url of urls) expect(existsSync(join(publicDir, ...url.split("/").filter(Boolean)))).toBe(true);
    expect(await missingBrowserAssets(publicDir, "/_whippet")).toEqual([]);
  }, 60_000);

  test("refuses a project with server routes and a live component, and leaves dist/ alone", async () => {
    const { root, code, errors } = await build({
      ...CONTENT,
      "app/api/users.ts": "export const GET = () => [];\n",
      "app/pages/counter.whip": "@server\n  state count = 0\n\np {count}\n",
      "dist/keep.txt": "previous build\n",
    });
    expect(code).toBe(1);
    expect(errors).toContain("these files need a server");
    expect(errors).toContain("app/api/users.ts: a server route");
    expect(errors).toContain("app/pages/counter.whip: a live component");
    expect(readFileSync(join(root, "dist", "keep.txt"), "utf8")).toBe("previous build\n");
  });

  test("refuses a page with parameters that nothing prerendered", async () => {
    const { root, code, errors } = await build({
      ...CONTENT,
      "whippet.config.ts": `export default { secret: "${"s".repeat(32)}" };\n`,
    });
    expect(code).toBe(1);
    expect(errors).toContain("no URL of these pages was prerendered");
    expect(errors).toContain("app/pages/notes/[slug].whip (/notes/:slug)");
    expect(existsSync(join(root, "dist"))).toBe(false);
  }, 60_000);
});

describe("whippet build --static (bin arguments)", () => {
  test("reaches the static build through runServeCommand", async () => {
    const root = tempProject({ ...CONTENT, "app/server.ts": "export default (app) => app;\n" });
    roots.push(root);
    const errors: string[] = [];
    const io = { cwd: root, stdout: () => undefined, stderr: (t: string) => errors.push(t) };
    expect(await runServeCommand("build", ["--static"], io)).toBe(1);
    expect(errors.join("\n")).toContain("app/server.ts: adds routes");
    expect(await runServeCommand("build", ["--static", "--compile"], io)).toBe(2);
  });
});
