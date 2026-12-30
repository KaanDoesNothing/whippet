/**
 * `whippet build --static` (decision 0302): for a site whose every route can be prerendered, a build that is only
 * `dist/public`, ready for any static host. Projects that need a server are refused before anything is built,
 * with every reason listed: server routes, `app/server.ts`, middleware and live components. After prerendering,
 * a page with route parameters of which no URL was prerendered fails the build too, because a static host could
 * never answer it.
 */
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG_FILES } from "../config";
import { STATIC_ENV } from "../prerender/not-found";
import { scanPages } from "../router/scan";
import { readSettings } from "../settings";
import { STYLES_DIR } from "../styles/manifest";
import { ASSETS_DIR } from "../assets/names";
import { contentHash, RUNTIME_CSS, RUNTIME_FILE } from "../client/asset";
import { CLIENT_DIR } from "../client/bundle";
import { NAVIGATION_FILE } from "../client/navigate/server";
import { bundledFiles, runBuild, type BuildOptions } from "./build";
import { filesUnder } from "./embedded";

/** Where the static build is staged inside the project before it becomes `dist/public`. */
const STAGE = join(".whippet", "static");

/** The plugin path when the config sets none: stylesheets are served under `<path>/styles/` (decision 0152). */
const DEFAULT_PATH = "/_whippet";

/**
 * Why the project at `root` cannot be a static site, one line per file; empty when nothing stands in the way.
 * `files` are the project-relative paths `whippet build` bundles.
 *
 * @example
 * ```ts
 * await staticProblems("/repo/site", ["app/api/users.ts", "app/pages/index.whip"]);
 * // ["app/api/users.ts: a server route answers requests at runtime."]
 * ```
 */
export async function staticProblems(root: string, files: readonly string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    const name = file.slice(file.lastIndexOf("/") + 1);
    if (file === "app/server.ts") {
      problems.push(`${file}: adds routes, plugins or hooks that run on a server.`);
    } else if (name === "_middleware.ts" || file.startsWith("app/middleware/")) {
      problems.push(`${file}: middleware runs on every request.`);
    } else if (file.startsWith("app/api/")) {
      problems.push(`${file}: a server route answers requests at runtime (GET, POST, ...).`);
    } else if (file.endsWith(".whip") && /^@server\b/m.test(await Bun.file(join(root, file)).text())) {
      problems.push(`${file}: a live component (@server) sends its actions to the server.`);
    }
  }
  return problems;
}

/** A regular expression for the URLs an Elysia path such as `/users/:id` or `/docs/*` matches. */
function routePattern(path: string): RegExp {
  const parts = path.split("/").map((part) => {
    if (part === "*") return ".*";
    if (part.startsWith(":")) return "[^/]+";
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  return new RegExp(`^${parts.join("/")}$`);
}

/**
 * The pages with route parameters of which no URL is among `written`, as `file (path)` lines.
 *
 * @example
 * ```ts
 * uncoveredPages([{ path: "/blog/:slug", file: "/repo/app/pages/blog/[slug].whip" }], ["/blog"], "/repo");
 * // ["app/pages/blog/[slug].whip (/blog/:slug)"]
 * ```
 */
export function uncoveredPages(
  pages: readonly { readonly path: string; readonly file: string }[],
  written: readonly string[],
  root: string,
): string[] {
  const uncovered: string[] = [];
  for (const page of pages) {
    if (!page.path.includes(":") && !page.path.includes("*")) continue;
    const pattern = routePattern(page.path);
    if (written.some((path) => pattern.test(path))) continue;
    const file = resolve(page.file)
      .slice(resolve(root).length + 1)
      .replaceAll("\\", "/");
    uncovered.push(`${file} (${page.path})`);
  }
  return uncovered;
}

/** URL paths of the pages prerendered into `publicDir`, leaving out `index.html` files copied from `public/`. */
async function prerenderedPaths(publicDir: string, projectPublic: string): Promise<string[]> {
  const paths: string[] = [];
  for (const file of await filesUnder(publicDir)) {
    if (!file.endsWith("index.html") || (file !== "index.html" && !file.endsWith("/index.html"))) continue;
    if (existsSync(join(projectPublic, ...file.split("/")))) continue;
    paths.push(`/${file.slice(0, -"index.html".length)}`.replace(/(.)\/$/, "$1"));
  }
  return paths;
}

/** The plugin `path` from the project's config, which decides where pages link their stylesheets. */
async function pluginPath(root: string): Promise<string> {
  const name = CONFIG_FILES.find((file) => existsSync(join(root, file)));
  if (name === undefined) return DEFAULT_PATH;
  const module: unknown = await import(pathToFileURL(join(root, name)).href);
  const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  const path: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "path") : undefined;
  return typeof path === "string" ? path : DEFAULT_PATH;
}

/**
 * Writes the browser files a server would answer under the plugin path, at the URLs the prerendered pages link them
 * from (decision 0336): the runtime and its stylesheet at `<path>/runtime/<hash>`, the client bundles at
 * `<path>/client/` and the navigation script at `<path>/navigate/<hash>.js`. Islands (`@client` without
 * `@server`) and smooth navigation need no server, so a static site keeps them. Returns the files it wrote,
 * relative to `publicDir`.
 *
 * @example
 * ```ts
 * await copyBrowserAssets(".whippet/static", ".whippet/static/public", "/_whippet"); // ["_whippet/runtime/….js", ...]
 * ```
 */
export async function copyBrowserAssets(stage: string, publicDir: string, path: string): Promise<string[]> {
  const base = path.split("/").filter(Boolean);
  const written: string[] = [];
  const write = async (parts: readonly string[], text: string | Blob) => {
    await mkdir(join(publicDir, ...base, ...parts.slice(0, -1)), { recursive: true });
    await Bun.write(join(publicDir, ...base, ...parts), text);
    written.push([...base, ...parts].join("/"));
  };
  const runtime = Bun.file(join(stage, ...RUNTIME_FILE.split("/")));
  if (await runtime.exists()) {
    const code = await runtime.text();
    await write(["runtime", `${contentHash(code)}.js`], code);
    await write(["runtime", `${contentHash(RUNTIME_CSS)}.css`], RUNTIME_CSS);
  }
  const clients = join(stage, ...CLIENT_DIR.split("/"));
  if (existsSync(clients)) {
    for (const name of await readdir(clients)) {
      if (name.endsWith(".js")) await write(["client", name], Bun.file(join(clients, name)));
    }
  }
  const navigation = Bun.file(join(stage, ...NAVIGATION_FILE.split("/")));
  if (await navigation.exists()) {
    const code = await navigation.text();
    await write(["navigate", `${contentHash(code)}.js`], code);
  }
  return written;
}

/**
 * Browser files that a prerendered page links under the plugin path but the static site does not have, as
 * `page: url`. A page that links a runtime the build did not write would load without its scripts.
 *
 * @example
 * ```ts
 * await missingBrowserAssets(publicDir, "/_whippet"); // []
 * ```
 */
export async function missingBrowserAssets(publicDir: string, path: string): Promise<string[]> {
  // The plugin checks at startup that its path holds only `[\w\-./]`, so a dot is the only character to escape.
  const prefix = path.replace(/\/$/, "").replaceAll(".", "\\.");
  const pattern = new RegExp(`(?:src|href)="(${prefix}/(?:runtime|client|navigate)/[^"]+)"`, "g");
  const missing: string[] = [];
  for (const file of (await filesUnder(publicDir)).filter((name) => name.endsWith(".html"))) {
    const html = await Bun.file(join(publicDir, file)).text();
    for (const match of html.matchAll(pattern)) {
      const url = match[1] ?? "";
      if (!existsSync(join(publicDir, ...url.split("/").filter(Boolean)))) missing.push(`${file}: ${url}`);
    }
  }
  return missing;
}

/**
 * Runs `whippet build --static` and returns the exit code. On success `dist/` holds only `public/`: the copied
 * static files, every prerendered page, `404.html` from the not-found page, the sitemap when the config has a site
 * address, and the extracted stylesheets under the path the pages link them from. On failure `dist/` is unchanged.
 *
 * @example
 * ```ts
 * process.exitCode = await runStaticBuild({ root: process.cwd(), log: console.log, error: console.error });
 * ```
 */
export async function runStaticBuild(options: BuildOptions): Promise<number> {
  const { root } = options;
  const outdir = join(root, options.outdir ?? "dist");
  const settings = await readSettings(root);
  const problems = await staticProblems(root, await bundledFiles(root, settings.content.dir, settings.pages));
  const fail = (lines: readonly string[], why: string): number => {
    options.error(`whippet build --static: ${why}`);
    for (const line of lines) options.error(`  ${line}`);
    options.error(`whippet build --static: failed; ${options.outdir ?? "dist"}/ was not changed.`);
    return 1;
  };
  if (problems.length > 0) {
    return fail(problems, "these files need a server, so the site cannot be static. Use `whippet build` instead:");
  }
  const stage = join(root, STAGE);
  await rm(stage, { recursive: true, force: true });
  const previous = Bun.env[STATIC_ENV];
  Bun.env[STATIC_ENV] = "1";
  try {
    const code = await runBuild({ ...options, outdir: STAGE, prerender: true });
    if (code !== 0) return code;
  } finally {
    if (previous === undefined) Reflect.deleteProperty(Bun.env, STATIC_ENV);
    else Bun.env[STATIC_ENV] = previous;
  }
  try {
    const publicDir = join(stage, "public");
    await mkdir(publicDir, { recursive: true });
    const pagesDir = join(stage, ...(settings.pages ?? "app/pages").split("/"));
    const pages = existsSync(pagesDir) ? scanPages(pagesDir).pages : [];
    const uncovered = uncoveredPages(pages, await prerenderedPaths(publicDir, join(root, "public")), stage);
    if (uncovered.length > 0) {
      return fail(
        uncovered,
        "no URL of these pages was prerendered. List them in `prerender.routes` or link to them from a prerendered page:",
      );
    }
    // The stylesheets the pages link (decision 0152), at the URL they link them from.
    const styles = join(stage, ...STYLES_DIR.split("/"));
    if (existsSync(styles)) {
      const target = join(publicDir, ...(await pluginPath(root)).split("/").filter(Boolean), "styles");
      for (const name of await readdir(styles)) {
        if (name.startsWith("manifest.json")) continue;
        if (existsSync(join(target, name))) return fail([name], `public/ already has a file the stylesheets need:`);
        await mkdir(target, { recursive: true });
        await cp(join(styles, name), join(target, name));
      }
    }
    // Imported images and fonts (decision 0371), at the URL the pages use.
    const assets = join(stage, ...ASSETS_DIR.split("/"));
    if (existsSync(assets)) {
      const target = join(publicDir, ...(await pluginPath(root)).split("/").filter(Boolean), "assets");
      await mkdir(target, { recursive: true });
      await cp(assets, target, { recursive: true });
    }
    const path = await pluginPath(root);
    await copyBrowserAssets(stage, publicDir, path);
    const missing = await missingBrowserAssets(publicDir, path);
    if (missing.length > 0) return fail(missing, "pages link browser files that the build did not write:");
    await rm(outdir, { recursive: true, force: true });
    await mkdir(outdir, { recursive: true });
    await rename(publicDir, join(outdir, "public"));
    options.log(`whippet build --static: ${options.outdir ?? "dist"}/public is a static site; deploy that folder.`);
    return 0;
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
