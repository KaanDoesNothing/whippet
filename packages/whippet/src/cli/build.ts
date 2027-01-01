/**
 * `whippet build`: bundles a project into `dist/` so that `whippet start` (or `bun dist/server.js`) serves it
 * without compiling anything (decision 0122).
 *
 * Output:
 * - `server.js`: the server bundle for Bun, with every template, the config and `app/server.ts` compiled in;
 * - `public/`: a copy of the project's static files;
 * - a placeholder for every bundled file at its project path (`app/pages/index.whip`, `whippet.config.ts`, ...),
 *   so the framework core finds pages on disk as in development; imports of them are answered from the bundle.
 */
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { whippetPlugin, type StyleGraph } from "../bun";
import { ASSETS_DIR } from "../assets/names";
import { writeAssets } from "../assets/variants";
import { buildFonts } from "../fonts/serve";
import { buildOgFiles } from "../og/build";
import type { AssetGraph } from "../assets/value";
import { RUNTIME_CHUNKS_FILE, RUNTIME_FILE } from "../client/asset";
import { PUSH_FILE } from "../realtime/push-asset";
import { bundleHelpers, HELPERS_FILE, sourceUsesHelpers } from "../client/helpers/asset";
import { bundleHelper, sourceUsesShortcuts, UI_FILES, type HelperScript } from "../client/ui/asset";
import { browserScripts, configVite } from "./browser-scripts";
import { extractClient, type ClientSources } from "../client/bundle";
import { NAVIGATION_CHUNKS_FILE, NAVIGATION_FILE, configUsesNavigation } from "../client/navigate/server";
import { CONFIG_FILES } from "../config";
import { routeModuleFiles } from "../router/api-scan";
import { localeFiles } from "../i18n/messages";
import { jobFiles } from "../jobs/config";
import { taskFiles } from "../tasks/task";
import { MIGRATIONS_DIR } from "../db/migrations";
import { configPrerenders } from "../rules/prerender";
import { DEFAULT_CONTENT_DIR, readSettings } from "../settings";
import { buildPrerenderMode, runPrerender } from "./prerender";
import { precompressDir } from "./precompress";
import { STYLES_DIR } from "../styles/manifest";
import { extractStyles, readStyleConfig } from "../styles/extract";
import { externalsPlugin, lazyParserPlugin, optionalPeersPlugin } from "./externals";
import { describeStartupImport, startupImports } from "./startup-imports";
import { listFiles, serverEntry } from "./project";
import { builtFiles, builtSource, writeBuiltProject } from "../modules/build";
import { callHooks, projectConfigAt } from "../modules/project";

const SERVE_BUILT = fileURLToPath(new URL("./serve-built.ts", import.meta.url));
const SERVE_VERCEL = fileURLToPath(new URL("./vercel/handler.ts", import.meta.url));

/**
 * What the server entry of a Vercel function needs (decision 0780): the tasks each cron path runs.
 *
 * @example
 * ```ts
 * const vercel: VercelEntry = { tasks: { 0: ["cleanup"] } };
 * ```
 */
export interface VercelEntry {
  readonly tasks: Readonly<Record<string, readonly string[]>>;
}

/**
 * Packages the bundle leaves as imports: native, or loaded only by other commands. `whippet build --compile`
 * leaves them out of the executable too (decision 0300).
 *
 * @example
 * ```ts
 * await Bun.build({ entrypoints, external: EXTERNAL });
 * ```
 */
export const EXTERNAL = ["oxc-parser", "typescript", "prettier", "prettier-plugin-whippet"];

/**
 * Options of {@link runBuild}.
 *
 * @example
 * ```ts
 * const options: BuildOptions = { root: process.cwd(), log: console.log };
 * ```
 */
export interface BuildOptions {
  /** The project folder. */
  readonly root: string;
  /** Output folder name inside `root`. Defaults to `dist`. */
  readonly outdir?: string;
  /** Module exporting `loadConfig` and `createApp` instead of the framework core; used by tests. */
  readonly framework?: string;
  /** Receives progress lines. */
  readonly log: (text: string) => void;
  /** Receives build errors, with code frames for templates. */
  readonly error: (text: string) => void;
  /** Prerenders every page, as `--prerender` does, whatever the config says (decision 0165). */
  readonly prerender?: boolean;
  /** Bundles the server as a Vercel function's handler instead of a listening server (decision 0780). */
  readonly vercel?: VercelEntry;
}

const posix = (path: string): string => path.split(sep).join("/");

/**
 * The project files that go into the bundle, by project-relative path: every template, every Markdown file under
 * `app/` and the content directory (decision 0160), the config, `app/server.ts`, and the server routes and
 * middleware (decision 0216). Markdown elsewhere, such as a README, is not part of the app.
 *
 * @example
 * ```ts
 * await bundledFiles("/repo/site"); // ["app/pages/index.whip", "app/content/blog/hello.md", "whippet.config.ts"]
 * ```
 */
/** Whether any bundled `.whip` file has a `@server` section, so the build needs the browser runtime. */
async function hasLiveTemplate(root: string, files: readonly string[]): Promise<boolean> {
  for (const file of files) {
    if (file.endsWith(".whip") && /^@server\b/m.test(await readFile(builtSource(root, file), "utf8"))) return true;
  }
  return false;
}

/**
 * Whether a template or Markdown page of the app passes `uses`: an app helper (decision 0530), whose script the build
 * then writes. Markdown counts too, since a plain `<form data-autosave>` in a page's HTML gets the script without
 * the runtime (decision 0594).
 */
async function sourcesUse(root: string, files: readonly string[], uses: (source: string) => boolean): Promise<boolean> {
  for (const file of files) {
    if (!file.endsWith(".whip") && !file.endsWith(".md")) continue;
    if (uses(await readFile(builtSource(root, file), "utf8"))) return true;
  }
  return false;
}

/**
 * The helper scripts of decision 0517 that the app's pages may link: `toasts` when the config turns it on,
 * `shortcuts` when a source lists a `data-shortcut` (decision 0594).
 */
async function usedHelperScripts(root: string, files: readonly string[], toasts: unknown): Promise<HelperScript[]> {
  const used: HelperScript[] = [];
  if (toasts === true) used.push("toasts");
  if (await sourcesUse(root, files, sourceUsesShortcuts)) used.push("shortcuts");
  return used;
}

/**
 * The config file's default export, for build steps that read a key of it. `projectConfigAt` has a config only for
 * projects with layers or modules; any other project's config is read from the file (as `configVite` does), so a
 * build step never sees a project without one as having no `fonts` or `og` (decision 0630).
 *
 * @example
 * ```ts
 * const config = await configFile("/repo/site"); // { secret: "...", session: {} }
 * ```
 */
export async function configFile(root: string): Promise<unknown> {
  const name = CONFIG_FILES.find((file) => existsSync(join(root, file)));
  if (name === undefined) return undefined;
  const module: unknown = await import(pathToFileURL(join(root, name)).href);
  return typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
}

/** The config's `toasts` key. */
function configToasts(config: unknown): unknown {
  return typeof config === "object" && config !== null ? Reflect.get(config, "toasts") : undefined;
}

export async function bundledFiles(
  root: string,
  contentDir = DEFAULT_CONTENT_DIR,
  pagesDir = "app/pages",
): Promise<string[]> {
  // Templates under `app/` and the pages folder only (decision 0280): a page reaches every other template through
  // its imports, which the bundler follows, and a project may keep `.whip` files that are not part of the app,
  // such as test fixtures or docs samples that fail to compile on purpose.
  const files: string[] = [];
  for (const dir of [join(root, "app"), resolve(root, pagesDir)].filter((path) => existsSync(path))) {
    for (const file of await listFiles(dir, ".whip")) {
      const path = posix(relative(root, file));
      if (!files.includes(path) && !path.startsWith("../")) files.push(path);
    }
  }
  files.sort();
  const markdownDirs = [join(root, "app"), resolve(root, contentDir)].filter((dir) => existsSync(dir));
  for (const dir of markdownDirs) {
    for (const file of await listFiles(dir, ".md")) {
      const path = posix(relative(root, file));
      if (!files.includes(path) && !path.startsWith("../")) files.push(path);
    }
  }
  const config = CONFIG_FILES.find((name) => existsSync(join(root, name)));
  if (config !== undefined) files.push(config);
  if (serverEntry(root) !== null) files.push("app/server.ts");
  // Server routes and middleware are found on disk at startup like pages, so they get placeholders too (0216).
  files.push(...routeModuleFiles(root));
  // Message catalogs are imported on first use like pages, so they are bundled too (decision 0292).
  files.push(...localeFiles(root));
  // Tasks are found on disk at startup and imported when they run, like server routes (decision 0417).
  files.push(...taskFiles(root));
  // Jobs, listeners and notifications are imported at startup the same way (decision 0575).
  files.push(...jobFiles(root));
  // The files of layers and modules, at their place in the output (decision 0437).
  for (const key of (await builtFiles(root, (dir) => bundledFiles(dir))).keys()) {
    if (!files.includes(key)) files.push(key);
  }
  return files;
}

/**
 * Source of the generated server entry: static imports of `files` (so `Bun.build` compiles and bundles them)
 * and a call to `serveBuilt` with the output folder as root. It sets `WHIPPET_BUILD_ID` to `buildId` unless the
 * environment already has one, so every process started from one build accepts its snapshots (decision 0181).
 *
 * @example
 * ```ts
 * serverEntrySource("/repo/site", ["app/pages/index.whip"]);
 * ```
 */
export function serverEntrySource(
  root: string,
  files: readonly string[],
  framework?: string,
  buildId: string = crypto.randomUUID(),
  vercel?: VercelEntry,
): string {
  const spec = (path: string): string => JSON.stringify(posix(path));
  const imports = files.map((file, i) => `import * as m${String(i)} from ${spec(builtSource(root, file))};`);
  const entries = files.map((file, i) => `    ${JSON.stringify(file)}: m${String(i)},`);
  if (framework !== undefined) imports.push(`import * as framework from ${spec(framework)};`);
  // The Vercel function's bundle exports a handler instead of listening (decision 0780).
  const serve =
    vercel === undefined
      ? `import { serveBuilt } from ${spec(SERVE_BUILT)};`
      : `import { serveVercel } from ${spec(SERVE_VERCEL)};`;
  const extra = vercel === undefined ? "" : `, ${JSON.stringify({ tasks: vercel.tasks })}`;
  return `// Generated by \`whippet build\`; do not edit. Run the bundle with \`whippet start\` or \`bun dist/server.js\`.
${serve}
${imports.join("\n")}

process.env.WHIPPET_BUILD_ID ||= ${JSON.stringify(buildId)};
export default await ${vercel === undefined ? "serveBuilt" : "serveVercel"}({
  root: import.meta.dir,
  main: import.meta.main,
  modules: {
${entries.join("\n")}
  },
}${extra}${framework === undefined ? "" : ", framework"});
`;
}

/** A placeholder says where the code went; it is never executed. */
async function writePlaceholders(root: string, outdir: string, files: readonly string[]): Promise<void> {
  for (const file of files) {
    const target = join(outdir, file);
    await mkdir(dirname(target), { recursive: true });
    // Templates keep their source so the framework core can read them like in development; TypeScript files
    // become a stub that fails loudly if anything ever loads it without the bundle's plugin.
    const content = /\.(?:whip|md)$/.test(file)
      ? await readFile(builtSource(root, file), "utf8")
      : `throw new Error(${JSON.stringify(`${file} is compiled into server.js; start it with \`whippet start\`.`)});\n`;
    await writeFile(target, content);
  }
}

/** A source map path as seen from the project; outside it, from `node_modules`/`packages` on, else the file name. */
function projectSource(source: string, mapDir: string, root: string): string {
  // Virtual modules are written `namespace:path`; only the path part can name a folder.
  // A Windows drive (`C:\` or `C:/`) is not a namespace.
  const colon = /^[\w.-]+:(?![\\/])/.exec(source)?.[0] ?? "";
  const path = source.slice(colon.length);
  const absolute = resolve(mapDir, path);
  const fromRoot = posix(relative(root, absolute));
  if (!fromRoot.startsWith("../") && !isAbsolute(fromRoot)) return colon + fromRoot;
  const normalized = posix(absolute);
  const anchor = Math.max(normalized.lastIndexOf("/node_modules/"), normalized.indexOf("/packages/"));
  return colon + (anchor === -1 ? normalized.slice(normalized.lastIndexOf("/") + 1) : normalized.slice(anchor + 1));
}

/**
 * Rewrites the source map's paths relative to the project, so a deployed map never shows the build machine's
 * folders (decision 0645). Bun writes them relative to the map file, which can climb out of the project when the
 * build runs from elsewhere; files outside the project keep only the path from their `node_modules` or `packages`
 * folder on.
 *
 * @example
 * ```ts
 * await relativizeSourceMap("dist/server.js.map", "dist", process.cwd());
 * ```
 */
export async function relativizeSourceMap(mapPath: string, mapDir: string, root: string): Promise<void> {
  const file = Bun.file(mapPath);
  if (!(await file.exists())) return;
  const map: unknown = await file.json();
  if (typeof map !== "object" || map === null || !("sources" in map) || !Array.isArray(map.sources)) return;
  const sources: unknown[] = map.sources;
  const rewritten = sources.map((source) =>
    typeof source === "string" ? projectSource(source, mapDir, root) : source,
  );
  // Source text is left out: generated modules (compiled templates, asset modules, the entry) import framework
  // files by absolute path. Line mappings stay, and the sources are on the developer's machine.
  // Nulls rather than no field at all: Bun's own source map reader expects one entry per source.
  await Bun.write(mapPath, JSON.stringify({ ...map, sources: rewritten, sourcesContent: rewritten.map(() => null) }));
}

/**
 * Builds the project at `options.root` into `dist/` and returns the exit code: 0 on success, 1 when a file
 * does not compile or bundle (the errors are reported through `options.error`).
 *
 * @example
 * ```ts
 * process.exitCode = await runBuild({ root: process.cwd(), log: console.log, error: console.error });
 * ```
 */
export async function runBuild(options: BuildOptions): Promise<number> {
  const { root } = options;
  const outdir = join(root, options.outdir ?? "dist");
  const settings = await readSettings(root);
  // Reading the settings applied the config's layers and modules; their hooks see the build (decision 0435).
  const config = projectConfigAt(root);
  const configValue = config ?? (await configFile(root));
  await callHooks(config, "build:before", { root, outdir });
  const files = await bundledFiles(root, settings.content.dir, settings.pages);
  const entry = join(root, ".whippet", "build", "server.ts");
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, serverEntrySource(root, files, options.framework, undefined, options.vercel));

  // Built next to the output folder (same depth, so source map paths stay right) and swapped in at the end: a
  // failed build leaves the previous one in place.
  const stage = join(root, `.${basename(outdir)}-build`);
  await rm(stage, { recursive: true, force: true });
  // Every template's and stylesheet's CSS, recorded while bundling, for one stylesheet per page (decision 0152).
  const styles: StyleGraph = new Map();
  // Every component's client module, for one script per page (decision 0271).
  const clients: ClientSources = new Map();
  // Every imported image and font, copied with its resized copies (decision 0370).
  const assets: AssetGraph = new Map();
  const result = await Bun.build({
    entrypoints: [entry],
    outdir: stage,
    target: "bun",
    format: "esm",
    naming: "server.js",
    // Bun writes each module's path as a comment, relative to wherever the build ran; minifying whitespace drops
    // those comments so a bundle never shows the build machine's folders. Names stay readable for stack traces,
    // and the linked source map still points errors at the source (decision 0645).
    minify: { whitespace: true, syntax: true, identifiers: false },
    sourcemap: "linked",
    plugins: [
      // Before externalsPlugin: the compiler's parser is loaded on first use, not at startup (decision 0880).
      lazyParserPlugin(root),
      externalsPlugin(root, EXTERNAL),
      optionalPeersPlugin(root),
      whippetPlugin({ root, dev: false, styles, settings, clients, assets }),
    ],
    external: EXTERNAL,
    // The import graph, to find packages the bundle cannot start without (decision 0880).
    metafile: true,
    throw: false,
  });
  if (!result.success) {
    for (const log of result.logs) options.error(log.message);
    options.error(`whippet build: failed; ${posix(relative(root, outdir))}/ was not changed.`);
    await rm(stage, { recursive: true, force: true });
    return 1;
  }
  for (const log of result.logs) options.log(log.message);
  const startup = result.metafile === undefined ? [] : startupImports(result.metafile, root);
  if (startup.length > 0 && options.vercel !== undefined) {
    // A Vercel function has no node_modules: it would exit before answering a request (decision 0880).
    options.error(
      "whippet build: the server imports packages a Vercel function cannot load, since it has no node_modules, " +
        "so the function would fail at startup:",
    );
    for (const found of startup) options.error(`  ${describeStartupImport(found)}`);
    options.error("Import them only where they are used, with `await import(...)`, or leave them out of the server.");
    options.error("whippet build: failed; .vercel/output/ was not changed.");
    await rm(stage, { recursive: true, force: true });
    return 1;
  }
  for (const found of startup) {
    options.log(
      `whippet build: note: server.js imports ${describeStartupImport(found)}; ` +
        "deploy node_modules next to it, or it cannot start.",
    );
  }
  await relativizeSourceMap(join(stage, "server.js.map"), stage, root);

  if (existsSync(join(root, "public"))) await cp(join(root, "public"), join(stage, "public"), { recursive: true });
  // Layers' and modules' public folders and the manifests the built app reads (decision 0437).
  await writeBuiltProject(root, stage);
  // Copied as they are, so their checksums match the database's record of them (decision 0483).
  if (existsSync(join(root, MIGRATIONS_DIR))) {
    await cp(join(root, MIGRATIONS_DIR), join(stage, MIGRATIONS_DIR), { recursive: true });
  }
  try {
    // `vite build` makes the browser scripts when the config has `vite` (decision 0476), else `Bun.build`.
    const scripts = await browserScripts(root, config === null ? await configVite(root) : config.vite);
    const styleConfig = await readStyleConfig(root);
    const sheets = await extractStyles({ root, outdir: stage, graph: styles, config: styleConfig });
    if (sheets > 0) options.log(`whippet build: ${String(sheets)} stylesheet${sheets === 1 ? "" : "s"} extracted`);
    // Before prerendering, which serves them; under the plugin root, where the built server looks (0371).
    const assetFiles = await writeAssets(
      assets,
      join(stage, relative(root, resolve(root, styleConfig.root ?? ".")), ASSETS_DIR),
    );
    if (assetFiles > 0) options.log(`whippet build: ${String(assetFiles)} asset files written`);
    // Remote fonts are downloaded now, so the built server never contacts the font host (decision 0461).
    const fontFiles = await buildFonts(
      configValue,
      root,
      join(stage, relative(root, resolve(root, styleConfig.root ?? "."))),
    );
    if (fontFiles > 0) options.log(`whippet build: ${String(fontFiles)} font files written`);
    // The built server reads the Open Graph fonts from disk, relative to the plugin root (decision 0630).
    const ogFiles = await buildOgFiles(
      configValue,
      resolve(root, styleConfig.root ?? "."),
      join(stage, relative(root, resolve(root, styleConfig.root ?? "."))),
    );
    if (ogFiles > 0) options.log(`whippet build: ${String(ogFiles)} Open Graph font files copied`);
    // The browser runtime, where the built server's plugin looks for it, when a template is live (decision 0191),
    // and the pages' client bundles, which import it by its hash (decision 0271).
    if (clients.size > 0 || (await hasLiveTemplate(root, files))) {
      const pluginRoot = resolve(root, styleConfig.root ?? ".");
      // With its lazy chunks when the scripts make them (decision 0612); `vite build` keeps them in the core.
      const files = scripts.runtimeFiles === undefined ? null : await scripts.runtimeFiles();
      const runtime = files === null ? await scripts.runtime() : files.code;
      await Bun.write(join(stage, relative(root, pluginRoot), RUNTIME_FILE), runtime);
      if (files !== null) {
        await Bun.write(join(stage, relative(root, pluginRoot), RUNTIME_CHUNKS_FILE), JSON.stringify(files.chunks));
      }
      // The push script for pages with a listening component (decision 0424); small, so written with the runtime.
      await Bun.write(join(stage, relative(root, pluginRoot), PUSH_FILE), await scripts.push());
      const bundles = await extractClient({
        root,
        outdir: stage,
        graph: styles,
        sources: clients,
        config: styleConfig,
        runtime,
        bundle: scripts.client,
      });
      if (bundles > 0)
        options.log(`whippet build: ${String(bundles)} client bundle${bundles === 1 ? "" : "s"} written`);
    }
    // The app helpers script (decision 0530), for any template that uses a helper, live or not: a plain form with
    // `data-autosave` needs it too, and a built server may not have the sources to bundle it from.
    if (await sourcesUse(root, files, sourceUsesHelpers)) {
      const pluginRoot = resolve(root, styleConfig.root ?? ".");
      await Bun.write(join(stage, relative(root, pluginRoot), HELPERS_FILE), await bundleHelpers());
    }
    // The toasts and shortcuts scripts (decision 0517) the pages link, so a built server never bundles them (0594).
    for (const name of await usedHelperScripts(root, files, configToasts(configValue))) {
      const pluginRoot = resolve(root, styleConfig.root ?? ".");
      await Bun.write(join(stage, relative(root, pluginRoot), UI_FILES[name]), await bundleHelper(name));
    }
    // The navigation script, where the built server's plugin looks for it (decision 0311), with its lazy chunks
    // when the scripts make them (decision 0647); `vite build` keeps them in the script.
    if (await configUsesNavigation(root)) {
      const pluginRoot = resolve(root, styleConfig.root ?? ".");
      const navigation = scripts.navigationFiles === undefined ? null : await scripts.navigationFiles();
      await Bun.write(
        join(stage, relative(root, pluginRoot), NAVIGATION_FILE),
        navigation === null ? await scripts.navigation() : navigation.code,
      );
      if (navigation !== null) {
        const list = join(stage, relative(root, pluginRoot), NAVIGATION_CHUNKS_FILE);
        await Bun.write(list, JSON.stringify(navigation.chunks));
      }
    }
  } catch (error) {
    options.error(`whippet build: ${error instanceof Error ? error.message : String(error)}`);
    options.error(`whippet build: failed; ${posix(relative(root, outdir))}/ was not changed.`);
    await rm(stage, { recursive: true, force: true });
    return 1;
  }
  await writePlaceholders(root, stage, files);
  // A `prerender: true` route rule prerenders its pages even when the config has no `prerender` (0419).
  const mode =
    (await buildPrerenderMode(root, files, settings.prerender, options.prerender ?? false)) ??
    (settings.prerender !== false && (await configPrerenders(root)) ? "marked" : null);
  if (mode !== null && (await runPrerender(stage, mode, options)) !== 0) {
    options.error(`whippet build: prerendering failed; ${posix(relative(root, outdir))}/ was not changed.`);
    await rm(stage, { recursive: true, force: true });
    return 1;
  }
  // After prerendering, so the pages it wrote get variants too (decision 0254).
  const precompressed =
    (await precompressDir(join(stage, "public"))) +
    (await precompressDir(join(stage, STYLES_DIR))) +
    (await precompressDir(join(stage, ASSETS_DIR)));
  if (precompressed > 0) options.log(`whippet build: ${String(precompressed)} files precompressed`);
  await rm(outdir, { recursive: true, force: true });
  await rename(stage, outdir);
  await callHooks(config, "build:done", { root, outdir });
  options.log(`whippet build: ${String(files.length)} files bundled into ${posix(relative(root, outdir))}/server.js`);
  return 0;
}
