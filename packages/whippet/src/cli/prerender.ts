/**
 * Prerendering from the build output (decision 0165). `whippet build` runs the new `server.js` with
 * `WHIPPET_PRERENDER` set; the bundle then builds its app as `whippet start` would, prerenders instead of
 * listening, and exits. Running the real bundle means prerendered pages are exactly what the server would send.
 */
import type { AnyElysia } from "elysia";
import { join } from "node:path";
import { i18nOf } from "../i18n/config";
import { localePrefix } from "../i18n/routing";
import { STATIC_ENV, writeNotFoundPage } from "../prerender/not-found";
import { writeHeadersFile } from "../prerender/headers-file";
import { spaRoutes, writeSpaFallback } from "../prerender/spa";
import { SPA_ENV } from "../fetch-config";
import { planPrerender, prerender, type PrerenderMode } from "../prerender/run";
import { writeSitemap } from "../router/sitemap";
import { writeRobots } from "../router/robots";
import { writeExtrasFiles } from "../extras";
import type { Framework } from "./framework";
import { callHooks } from "../modules/project";
import { builtSource } from "../modules/build";

/** The environment variable that turns a server bundle into a prerender pass, with its mode as value. */
export const PRERENDER_ENV = "WHIPPET_PRERENDER";

/**
 * The prerender mode asked for by the environment, or `null` for a normal start.
 *
 * @example
 * ```ts
 * prerenderMode({ WHIPPET_PRERENDER: "all" }); // "all"
 * ```
 */
export function prerenderMode(env: Readonly<Record<string, string | undefined>>): PrerenderMode | null {
  const value = env[PRERENDER_ENV];
  return value === "all" || value === "marked" ? value : null;
}

/**
 * Prerenders the built app at `root` into `root/public` and returns the exit code: 1 when a required page
 * failed. Progress goes to stdout and problems to stderr, which the build forwards.
 *
 * @example
 * ```ts
 * process.exitCode = await prerenderBuilt(app, framework, built.root, "all");
 * ```
 */
export async function prerenderBuilt<Config>(
  app: AnyElysia,
  framework: Framework<Config>,
  root: string,
  mode: PrerenderMode,
): Promise<number> {
  const config = await framework.loadConfig(root);
  const planned = await planPrerender(config, root, mode);
  // Modules may add or drop paths (decision 0435).
  const routes = { paths: [...planned.paths] };
  await callHooks(config, "prerender:routes", routes);
  // An SPA build renders one shell per page with parameters, at its pattern (decision 0508).
  const spa = Bun.env[SPA_ENV] === "1" ? spaRoutes(config, root) : [];
  for (const route of spa) if (!routes.paths.includes(route.shell)) routes.paths.push(route.shell);
  const plan = { ...planned, paths: routes.paths };
  const result = await prerender((request) => app.handle(request), plan, join(root, "public"));
  for (const warning of result.warnings) console.error(`warning: ${warning}`);
  for (const error of result.errors) console.error(`error: ${error}`);
  console.log(`prerendered ${String(result.written.length)} pages`);
  const skipped = result.skipped?.length ?? 0;
  // Pages that do not exist in every language (decision 0922).
  if (skipped > 0) {
    console.log(
      `skipped ${String(skipped)} ${skipped === 1 ? "page missing in its" : "pages missing in their"} language`,
    );
  }
  const files = result.files ?? [];
  if (files.length > 0) console.log(`wrote ${String(files.length)} route file${files.length === 1 ? "" : "s"}`);
  if (result.errors.length > 0) return 1;
  // A static site needs its not-found page as a file (decision 0302), one per language prefix too (decision 0926).
  if (Bun.env[STATIC_ENV] === "1") {
    const i18n = i18nOf(config);
    const prefixes = (i18n?.locales ?? []).map((locale) => (i18n === null ? "" : localePrefix(locale, i18n)));
    const pages = await writeNotFoundPage(
      (request) => app.handle(request),
      join(root, "public"),
      prefixes.filter((prefix) => prefix !== ""),
    );
    if (pages.length > 0) console.log(`wrote ${pages.join(", ")}`);
  }
  // A static host sends no security headers of its own; Netlify and Cloudflare Pages read them from `_headers`
  // (decision 0785).
  if (Bun.env[STATIC_ENV] === "1" && (await writeHeadersFile((request) => app.handle(request), join(root, "public"))))
    console.log("wrote _headers");
  if (Bun.env[SPA_ENV] === "1" && (await writeSpaFallback(join(root, "public"), spa))) console.log("wrote 200.html");
  // The prerendered pages, crawled links included, become the static site's sitemap (decision 0215).
  if ((await writeSitemap(config, join(root, "public"), result.written)) !== null) console.log("wrote sitemap.xml");
  // Generated Open Graph images, and for a static site the color mode script, the font stylesheet and robots.txt,
  // which a server would otherwise answer (decisions 0467 and 0468).
  const staticSite = Bun.env[STATIC_ENV] === "1";
  const extras = await writeExtrasFiles((request) => app.handle(request), join(root, "public"), staticSite);
  if (extras > 0) console.log(`wrote ${String(extras)} generated file${extras === 1 ? "" : "s"}`);
  if (staticSite && (await writeRobots(config, join(root, "public"))) !== null) console.log("wrote robots.txt");
  return 0;
}

/** A frontmatter line `prerender: true`, before the closing `---`. */
/** A page's output path: the project's `app/pages/...`, or a layer's under `.whippet/layers/<n>/`. */
const LAYERED_PAGE = /^(?:\.whippet\/layers\/\d+\/)?app\/pages\//;

const MARKED = /^---\r?\n(?:(?!---)[^\n]*\n)*?prerender:[ \t]*true[ \t]*\r?\n/;

/**
 * Whether and how a build prerenders: `all` with `--prerender` or a `prerender` config other than `false`;
 * `marked` when a `.md` page under `app/pages` says `prerender: true` in its frontmatter; otherwise `null`.
 * `prerender: false` in the config turns prerendering off unless `--prerender` is given.
 *
 * @example
 * ```ts
 * await buildPrerenderMode("/repo/site", ["app/pages/about.md"], undefined, false); // "marked" or null
 * ```
 */
export async function buildPrerenderMode(
  root: string,
  files: readonly string[],
  config: boolean | object | undefined,
  flag: boolean,
): Promise<PrerenderMode | null> {
  if (flag || (config !== undefined && config !== false)) return "all";
  if (config === false) return null;
  for (const file of files) {
    // A layer's pages are bundled under `.whippet/layers/<n>/` and read from the layer (decision 0484).
    if (!LAYERED_PAGE.test(file) || !file.endsWith(".md")) continue;
    if (MARKED.test(await Bun.file(builtSource(root, file)).text())) return "marked";
  }
  return null;
}

/**
 * Runs the server bundle in `outdir` as a prerender pass in a child process and returns its exit code. Its
 * output goes to `log` and `error`.
 *
 * @example
 * ```ts
 * const code = await runPrerender("/repo/site/.dist-build", "all", { log: console.log, error: console.error });
 * ```
 */
export async function runPrerender(
  outdir: string,
  mode: PrerenderMode,
  io: { readonly log: (text: string) => void; readonly error: (text: string) => void },
): Promise<number> {
  const child = Bun.spawn([process.execPath, join(outdir, "server.js")], {
    cwd: outdir,
    env: { ...process.env, [PRERENDER_ENV]: mode, NODE_ENV: "production" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  for (const line of out.split("\n")) if (line.trim() !== "") io.log(`whippet build: ${line.trimEnd()}`);
  for (const line of err.split("\n")) if (line.trim() !== "") io.error(`whippet build: ${line.trimEnd()}`);
  return code;
}
