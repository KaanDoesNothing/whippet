/**
 * `whippet build --static` (decision 0302): for a site whose every route can be prerendered, a build that is only
 * `dist/public`, ready for any static host. Projects that need a server are refused before anything is built,
 * with every reason listed: server routes, `app/server.ts`, middleware, what modules add, and live components.
 * `--without-server` builds anyway without the server parts, never with live components (decision 0920). After prerendering,
 * a page with route parameters of which no URL was prerendered fails the build too, because a static host could
 * never answer it.
 */
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG_FILES } from "../config";
import { STATIC_ENV } from "../prerender/not-found";
import { SPA_ENV } from "../fetch-config";
import { scanPages } from "../router/scan";
import { readSettings } from "../settings";
import { STYLES_DIR } from "../styles/manifest";
import { ASSETS_DIR } from "../assets/names";
import { contentHash, readRuntimeChunks, RUNTIME_CSS, RUNTIME_FILE } from "../client/asset";
import { HELPERS_FILE } from "../client/helpers/asset";
import { UI_FILES } from "../client/ui/asset";
import { CLIENT_DIR } from "../client/bundle";
import { NAVIGATION_CHUNKS_FILE, NAVIGATION_FILE } from "../client/navigate/server";
import { bundledFiles, runBuild, type BuildOptions } from "./build";
import { builtSource } from "../modules/build";
import { builtLayers } from "../modules/layers";
import { builtPath, projectAt } from "../modules/project";
import { filesUnder } from "./embedded";

/** The output folder of a layer's files in a build (decision 0437). */
const LAYER_PREFIX = /^\.whippet\/layers\/\d+\//;

/** Where the static build is staged inside the project before it becomes `dist/public`. */
const STAGE = join(".whippet", "static");

/** The plugin path when the config sets none: stylesheets are served under `<path>/styles/` (decision 0152). */
const DEFAULT_PATH = "/_whippet";

/** What a static site loses for each kind of server part, said once per line of the report. */
const LOST = {
  server: "the routes, plugins and hooks it adds answer only on a server; the static site has none of them.",
  route: "answers only on a server; on a static host a form or fetch that calls it gets the host's 404.",
  middleware: "ran while prerendering, but runs on no visitor's request (redirects, headers, checks).",
  plugin: "its routes and hooks answer only on a server; the static site has none of them.",
} as const;

/**
 * What stands between the project at `root` and a static site (decisions 0302 and 0920). `server` lists the parts
 * that need a server, one line each: `app/server.ts`, server routes, middleware, and the server routes, middleware
 * and plugins that modules add. `whippet build --static --without-server` builds without them. `live` lists the
 * templates with a live component, whose controls would be broken on a static host, so they always fail the build.
 * `files` are the project-relative paths `whippet build` bundles.
 *
 * @example
 * ```ts
 * await staticProblems("/repo/site", ["app/api/users.ts", "app/pages/index.whip"]);
 * // { server: ["app/api/users.ts: a server route; ..."], live: [] }
 * ```
 */
export async function staticProblems(
  root: string,
  files: readonly string[],
): Promise<{ readonly server: string[]; readonly live: string[] }> {
  const server: string[] = [];
  const live: string[] = [];
  for (const key of files) {
    // A layer's file has the same meaning as the project's at the same place (decision 0484).
    const file = key.replace(LAYER_PREFIX, "");
    const name = file.slice(file.lastIndexOf("/") + 1);
    if (file === "app/server.ts") {
      server.push(`${key}: ${LOST.server}`);
    } else if (name === "_middleware.ts" || file.startsWith("app/middleware/")) {
      server.push(`${key} (middleware): ${LOST.middleware}`);
    } else if (file.startsWith("app/api/")) {
      server.push(`${key} (server route): ${LOST.route}`);
    } else if (file.endsWith(".whip") && /^@server\b/m.test(await Bun.file(builtSource(root, key)).text())) {
      live.push(`${key}: a live component (@server) sends its actions to the server.`);
    }
  }
  // A module's files can live anywhere, so what it added is read from the resolved project (decision 0920).
  const project = projectAt(root);
  for (const part of project === null ? [] : project.serverParts) {
    const file = part.file === undefined || project === null ? "" : (builtPath(project, part.file) ?? part.file);
    const label =
      part.kind === "route"
        ? `server route ${part.path ?? ""} (${file})`
        : part.kind === "middleware"
          ? `middleware ${file}`
          : "Elysia plugin";
    server.push(`module ${part.module}, ${label}: ${LOST[part.kind]}`);
  }
  return { server, live };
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
 * `<path>/client/`, the navigation script at `<path>/navigate/<hash>.js`, and the helper scripts at `<path>/helpers/`
 * and `<path>/ui/`. Islands (`@client` without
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
    // The lazy chunks sit next to the core, which imports them by their file names (decision 0612).
    for (const chunk of await readRuntimeChunks(stage)) await write(["runtime", chunk.file], chunk.code);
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
    // Its lazy chunks sit next to it, which imports them by their file names (decision 0647).
    for (const chunk of await readRuntimeChunks(stage, NAVIGATION_CHUNKS_FILE)) {
      await write(["navigate", chunk.file], chunk.code);
    }
  }
  // The app helpers script and the toasts and shortcuts scripts, when the build wrote them (decision 0594).
  const helpers: [file: string, folder: string][] = [[HELPERS_FILE, "helpers"]];
  for (const file of Object.values(UI_FILES)) helpers.push([file, "ui"]);
  for (const [file, folder] of helpers) {
    const script = Bun.file(join(stage, ...file.split("/")));
    if (!(await script.exists())) continue;
    const code = await script.text();
    await write([folder, `${contentHash(code)}.js`], code);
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
  const pattern = new RegExp(`(?:src|href)="(${prefix}/(?:runtime|client|navigate|helpers|ui)/[^"]+)"`, "g");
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
export async function runStaticBuild(
  options: BuildOptions & { readonly spa?: boolean; readonly withoutServer?: boolean },
): Promise<number> {
  const { root } = options;
  const outdir = join(root, options.outdir ?? "dist");
  // Reading the settings resolves the modules, so their server parts are known below.
  const settings = await readSettings(root);
  const problems = await staticProblems(root, await bundledFiles(root, settings.content.dir, settings.pages));
  const fail = (lines: readonly string[], why: string): number => {
    options.error(`whippet build --static: ${why}`);
    for (const line of lines) options.error(`  ${line}`);
    options.error(`whippet build --static: failed; ${options.outdir ?? "dist"}/ was not changed.`);
    return 1;
  };
  if (problems.live.length > 0) {
    return fail(
      [...problems.live, ...problems.server],
      "these files need a server, so the site cannot be static. Use `whippet build` instead:",
    );
  }
  if (problems.server.length > 0 && options.withoutServer !== true) {
    return fail(
      problems.server,
      "these parts need a server. Use `whippet build`, or `whippet build --static --without-server` to build the " +
        "static site without them (GET paths listed in `prerender.routes` are still written as files):",
    );
  }
  if (problems.server.length > 0) {
    // Built anyway on request (decision 0920); each part is said once more, so the build log keeps the list.
    options.log("whippet build --static: building without the parts that need a server (--without-server):");
    for (const line of problems.server) options.log(`  ${line}`);
  }
  const stage = join(root, STAGE);
  await rm(stage, { recursive: true, force: true });
  const previous = Bun.env[STATIC_ENV];
  const previousSpa = Bun.env[SPA_ENV];
  Bun.env[STATIC_ENV] = "1";
  // With `--spa` every page is a shell, pages with parameters at their pattern (decision 0508).
  if (options.spa === true) Bun.env[SPA_ENV] = "1";
  try {
    const code = await runBuild({ ...options, outdir: STAGE, prerender: true });
    if (code !== 0) return code;
  } finally {
    if (previous === undefined) Reflect.deleteProperty(Bun.env, STATIC_ENV);
    else Bun.env[STATIC_ENV] = previous;
    if (previousSpa === undefined) Reflect.deleteProperty(Bun.env, SPA_ENV);
    else Bun.env[SPA_ENV] = previousSpa;
  }
  try {
    const publicDir = join(stage, "public");
    await mkdir(publicDir, { recursive: true });
    const pagesDir = join(stage, ...(settings.pages ?? "app/pages").split("/"));
    // The layers' pages too, at their place in the output, lowest priority first (decision 0484).
    const layerPages = (builtLayers(stage) ?? []).map((layer) => join(layer, "app", "pages"));
    const pagesDirs = [...layerPages, pagesDir].filter((dir) => existsSync(dir));
    const pages = pagesDirs.length > 0 ? scanPages(pagesDirs).pages : [];
    // An SPA covers every page with its shell and the fallback (decision 0508).
    const uncovered =
      options.spa === true ? [] : uncoveredPages(pages, await prerenderedPaths(publicDir, join(root, "public")), stage);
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
    const kind = options.spa === true ? "a single-page app with a 200.html fallback" : "a static site";
    options.log(`whippet build --static: ${options.outdir ?? "dist"}/public is ${kind}; deploy that folder.`);
    return 0;
  } finally {
    await rm(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
