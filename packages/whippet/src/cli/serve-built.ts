/**
 * The runtime of a `whippet build` output. The server bundle imports every template, the config and
 * `app/server.ts` statically, already compiled, and hands them to {@link serveBuilt}. It registers a Bun plugin that
 * answers imports of those files from the bundle, then builds the app exactly as `whippet dev` does, with the
 * output folder as the project root. The framework core can therefore find pages on disk and import them the same
 * way in development and production, while no template is compiled at runtime (decision 0122).
 */
import { plugin } from "bun";
import { Elysia, type AnyElysia } from "elysia";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { recordBuiltModules } from "../built-modules";
import { offerPrerendered, prerenderedFiles } from "../prerender/serve";
import { buildApp, defaultFramework, type Framework } from "./framework";
import { extractEmbedded } from "./embedded";
import { startupMessage } from "./startup-error";
import { prerenderBuilt, prerenderMode } from "./prerender";
import { shutdownTimeout, stopOnSignal } from "./shutdown";
import { reportStartFailure, requestedWorkers, runWorkers, serveAsWorker } from "./workers";

/**
 * What the generated server entry passes to {@link serveBuilt}.
 *
 * @example
 * ```ts
 * import * as page0 from "../../app/pages/index.whip";
 * await serveBuilt({ root: import.meta.dir, modules: { "app/pages/index.whip": page0 } });
 * ```
 */
export interface BuiltApp {
  /** The output folder: it holds the bundle, `public/` and a placeholder for every bundled file. */
  readonly root: string;
  /** Bundled modules by project-relative path with `/` separators. */
  readonly modules: Readonly<Record<string, Record<string, unknown>>>;
  /**
   * Whether the bundle is the process's entry (`bun dist/server.js`, the executable) rather than imported by
   * `whippet start`: then it stops gracefully on SIGTERM and SIGINT itself (decision 0304).
   */
  readonly main?: boolean;
}

const NAMESPACE = "whippet-built";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Registers the plugin that serves bundled modules for their paths under `built.root`. Only those exact paths are
 * matched, so every other import resolves as usual.
 *
 * @example
 * ```ts
 * registerBuiltModules({ root: import.meta.dir, modules: { "whippet.config.ts": config } });
 * ```
 */
export function registerBuiltModules(built: BuiltApp): void {
  const byPath = new Map<string, Record<string, unknown>>();
  for (const [path, module] of Object.entries(built.modules)) byPath.set(join(built.root, path), module);
  // Content collections read Markdown metadata from here instead of compiling the files (decision 0880).
  recordBuiltModules(byPath);
  if (byPath.size === 0) return;
  const filter = new RegExp(`^(?:${[...byPath.keys()].map(escapeRegExp).join("|")})$`);
  plugin({
    name: "whippet-built",
    setup(build) {
      // Claimed at resolution, into a namespace of their own: a `.whip` loader preloaded from the project's
      // `bunfig.toml` registers first and would otherwise compile the placeholders at runtime (decision 0122).
      build.onResolve({ filter }, (args) => ({ path: args.path, namespace: NAMESPACE }));
      build.onLoad({ filter, namespace: NAMESPACE }, (args) => ({
        exports: byPath.get(args.path) ?? {},
        loader: "object",
      }));
    },
  });
}

/**
 * Builds the production app from a build output: registers the bundled modules and creates the app with
 * `dev: false`. `NODE_ENV` becomes `production` unless it is set.
 *
 * @example
 * ```ts
 * const app = await createBuiltApp(built, defaultFramework);
 * app.listen(3000);
 * ```
 */
export async function createBuiltApp<Config>(built: BuiltApp, framework: Framework<Config>): Promise<AnyElysia> {
  // `Bun.env`, not `process.env`: Bun.build inlines `process.env.NODE_ENV` as "production" in the bundle, so code
  // that reads `Bun.env` must see the same. An empty value counts as unset.
  if (Bun.env.NODE_ENV === undefined || Bun.env.NODE_ENV === "") Bun.env.NODE_ENV = "production";
  registerBuiltModules(built);
  // Prerendered pages are answered before any route runs (decision 0165), but after the plugin's security headers
  // and route rules, so they carry the same headers as rendered pages (decision 0785). Not while prerendering.
  const pages = join(built.root, "public");
  if (prerenderMode(Bun.env) !== null || !existsSync(pages)) return buildApp(framework, built.root, false);
  const settle = offerPrerendered(pages);
  // Withdrawn even when the app fails to start, so a later app never takes a stale offer.
  const app = await buildApp(framework, built.root, false).finally(settle);
  if (settle()) return app;
  // An app made without `whippet()` (a framework of its own) has no plugin to take them; it owns its headers.
  const serve = prerenderedFiles(pages);
  return new Elysia().onRequest(async ({ request }) => (await serve(request)) ?? undefined).use(app);
}

/**
 * Listen address of the production server: `PORT` (default 3000) and `HOST` (default all interfaces).
 *
 * @example
 * ```ts
 * listenOptions({ PORT: "8080" }); // { port: 8080, hostname: "0.0.0.0" }
 * ```
 */
export function listenOptions(env: Readonly<Record<string, string | undefined>>): { port: number; hostname: string } {
  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new RangeError(`PORT must be a port number, not ${String(env.PORT)}.`);
  return { port, hostname: env.HOST ?? "0.0.0.0" };
}

/**
 * The address to print for a server: one listening on every interface (`0.0.0.0`, `::`) is shown as `localhost`,
 * which a browser can open; some refuse `http://0.0.0.0:3000/`, Chrome on Windows among them.
 *
 * @example
 * ```ts
 * displayUrl(new URL("http://0.0.0.0:3000/")); // "http://localhost:3000/"
 * ```
 */
export function displayUrl(url: URL | undefined): string {
  if (url === undefined) return "?";
  if (url.hostname !== "0.0.0.0" && url.hostname !== "[::]") return url.href;
  const shown = new URL(url.href);
  shown.hostname = "localhost";
  return shown.href;
}

/**
 * Ends a server that could not start. As the process's entry (`bun dist/server.js`, the executable), a port in
 * use or a failed startup check is one line, since Bun would print the minified bundle lines above the error;
 * otherwise the error goes to the caller, where `whippet start` explains it the same way.
 */
function explainAndExit(error: unknown, main: boolean): never {
  const message = main ? startupMessage(error, "whippet start") : null;
  if (message === null) throw error;
  console.error(message);
  process.exit(1);
}

/**
 * Entry of the generated server bundle: creates the app with the framework core (or `framework`, in tests) and
 * starts listening.
 *
 * @example
 * ```ts
 * await serveBuilt({ root: import.meta.dir, modules });
 * ```
 */
export async function serveBuilt<Config>(bundle: BuiltApp, framework?: Framework<Config>): Promise<AnyElysia> {
  const supervised = Bun.env.WHIPPET_SUPERVISED === "1";
  // `bun dist/server.js --workers 4` and the executable supervise workers instead of serving (decision 0700).
  const requested = bundle.main === true && !supervised ? requestedWorkers(process.argv, Bun.env) : undefined;
  if (typeof requested === "string") {
    console.error(`whippet start: ${requested}`);
    process.exit(2);
  }
  if (requested !== undefined) {
    // The executable runs itself again; a bundle runs under the same Bun.
    const cmd = Bun.isStandaloneExecutable ? [process.execPath] : [process.execPath, Bun.main];
    const code = await runWorkers({
      cmd,
      cwd: process.cwd(),
      requested,
      timeout: shutdownTimeout(process.env),
      log: (text) => {
        console.log(text);
      },
      error: (text) => {
        console.error(text);
      },
    });
    process.exit(code);
  }
  // Inside the executable of `whippet build --compile`, the build's files are embedded; served from a copy on
  // disk (decision 0301).
  const built = Bun.isStandaloneExecutable ? { ...bundle, root: await extractEmbedded(bundle.root) } : bundle;
  // Where `whippet-lang/db` finds the migrations the build copied (decision 0483), read on its first query.
  Bun.env.WHIPPET_BUILT_ROOT = built.root;
  let app: AnyElysia;
  try {
    app =
      framework === undefined ? await createBuiltApp(built, defaultFramework) : await createBuiltApp(built, framework);
  } catch (error) {
    explainAndExit(error, built.main === true && !supervised);
  }
  const mode = prerenderMode(Bun.env);
  if (mode !== null) {
    // `whippet build` ran this bundle to prerender it; it prints its own summary and exits.
    const code =
      framework === undefined
        ? await prerenderBuilt(app, defaultFramework, built.root, mode)
        : await prerenderBuilt(app, framework, built.root, mode);
    process.exit(code);
    // Not reached in a real run; keeps the app from listening if `process.exit` was replaced.
    return app;
  }
  const timeout = shutdownTimeout(process.env);
  // Workers share the port (decision 0700); `reusePort` is set only when the supervisor asks for it.
  const reusePort = supervised && Bun.env.WHIPPET_REUSE_PORT === "1";
  try {
    app.listen({ ...listenOptions(process.env), reusePort });
  } catch (error) {
    if (!supervised) explainAndExit(error, built.main === true);
    reportStartFailure(error);
    return app;
  }
  if (supervised) serveAsWorker(app, timeout);
  else if (built.main === true) stopOnSignal(app, timeout);
  const worker = supervised ? ` (worker ${Bun.env.WHIPPET_WORKER_ID ?? "?"})` : "";
  console.log(`whippet start: listening on ${displayUrl(app.server?.url)}${worker}`);
  return app;
}
