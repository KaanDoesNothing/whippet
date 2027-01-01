/**
 * The server process of `whippet dev`. The dev command starts a fresh one after every change, because Bun keeps
 * imported modules for the life of a process (decision 0120). It registers the `.whip` loader, compiles every
 * template up front so compile errors reach the overlay before any request, builds the app, listens on a free
 * local port and reports the port, or the errors, to the dev command over IPC.
 */
import { plugin } from "bun";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { WhippetCompileError, whippetPlugin } from "../bun";
import { devtoolsData, DEVTOOLS_TOKEN_ENV } from "../devtools/child";
import { enableTracing } from "../devtools/trace";
import { loadConfig } from "../config";
import { viteConfigFile } from "../vite/option";
import { buildApp, defaultFramework, importFramework, type Framework } from "./framework";
import { listFiles } from "./project";

/**
 * One problem shown in the error overlay: a heading and preformatted text (code frames or a stack).
 *
 * @example
 * ```ts
 * const problem: DevProblem = { title: "app/pages/index.whip", text: "error WHIP1001: ..." };
 * ```
 */
export interface DevProblem {
  readonly title: string;
  readonly text: string;
}

/**
 * The config's `vite` value, for the dev command to start Vite's dev server (decision 0477).
 *
 * @example
 * ```ts
 * const vite: ChildVite = { path: "/_whippet", config: null };
 * ```
 */
export interface ChildVite {
  /** The plugin's `path`. */
  readonly path: string;
  /** The Vite config file, or `null` to let Vite find one. */
  readonly config: string | null;
}

/**
 * What the server process tells the dev command: it is listening on `port`, or it could not start.
 *
 * @example
 * ```ts
 * const message: ChildMessage = { type: "ready", port: 51234 };
 * ```
 */
export type ChildMessage =
  | { readonly type: "ready"; readonly port: number; readonly vite?: ChildVite }
  | { readonly type: "error"; readonly problems: readonly DevProblem[] };

/**
 * Imports every `.whip` and `.md` file under `root/app` and returns one problem per file that does not compile. A broken
 * template imported by several files is reported once. Errors other than compile errors are left to the app,
 * which meets them when the file is actually used.
 *
 * @example
 * ```ts
 * const problems = await compileErrors("/repo/site", (path) => import(path));
 * ```
 */
export async function compileErrors(
  root: string,
  load: (url: string) => Promise<unknown> = (url) => import(url),
): Promise<DevProblem[]> {
  const problems = new Map<string, DevProblem>();
  // Templates and Markdown under `app/` are the app's (decisions 0160 and 0280); a README, a test fixture or a docs
  // sample elsewhere is not. A broken template outside `app/` that a page imports still fails when the app starts.
  const app = join(root, "app");
  const files = existsSync(app) ? [...(await listFiles(app, ".whip")), ...(await listFiles(app, ".md"))] : [];
  for (const file of files) {
    try {
      await load(pathToFileURL(file).href);
    } catch (error) {
      if (error instanceof WhippetCompileError) {
        problems.set(error.filename, { title: error.filename, text: error.message });
      }
    }
  }
  return [...problems.values()];
}

/**
 * A problem for any other error: its stack, which names the file and line, or its text.
 *
 * @example
 * ```ts
 * describeError(new Error("boom")); // { title: "Error: boom", text: "Error: boom\n    at ..." }
 * describeError(new Error("whippet: secret is empty. ...")); // { title: "The app could not start", text: "whippet: ..." }
 * ```
 */
export function describeError(error: unknown): DevProblem {
  if (error instanceof WhippetCompileError) return { title: error.filename, text: error.message };
  // Whippet's own startup checks (a short secret, an unknown option) say everything in the message; their stack
  // only lists Whippet's files.
  if (error instanceof Error && error.message.startsWith("whippet: ")) {
    return { title: "The app could not start", text: error.message };
  }
  if (error instanceof Error) return { title: `${error.name}: ${error.message}`, text: error.stack ?? error.message };
  return { title: "The server could not start", text: String(error) };
}

/**
 * Starts the app of `root` on a free port of 127.0.0.1 and reports the result through `send`. Returns a function
 * that stops the server, or `null` when it did not start.
 *
 * @example
 * ```ts
 * const stop = await runChild({ root, framework }, (message) => process.send?.(message));
 * ```
 */
export async function runChild<Config>(
  options: { readonly root: string; readonly framework: Framework<Config> },
  send: (message: ChildMessage) => void,
  load?: (url: string) => Promise<unknown>,
): Promise<(() => void) | null> {
  try {
    const problems = await compileErrors(options.root, load);
    if (problems.length > 0) {
      send({ type: "error", problems });
      return null;
    }
    // The dev server passes a token when it shows the DevTools panel (decision 0441); then requests are traced.
    const token = Bun.env[DEVTOOLS_TOKEN_ENV] ?? "";
    if (token !== "") enableTracing(options.root);
    const app = await buildApp(options.framework, options.root, true);
    if (token !== "") {
      app.onRequest((context: object) => {
        // `AnyElysia` types its context loosely; the request is always a `Request` in `onRequest`.
        const request: unknown = Reflect.get(context, "request");
        return request instanceof Request ? (devtoolsData(request, token) ?? undefined) : undefined;
      });
    }
    app.listen({ port: 0, hostname: "127.0.0.1" });
    const port = app.server?.port;
    if (port === undefined) throw new Error("The app did not start listening.");
    const vite = await childVite(options.root);
    send(vite === null ? { type: "ready", port } : { type: "ready", port, vite });
    return () => void app.stop(true);
  } catch (error) {
    send({ type: "error", problems: [describeError(error)] });
    return null;
  }
}

/** The config's `vite` value, or `null` when Vite is off. */
async function childVite(root: string): Promise<ChildVite | null> {
  const config = await loadConfig(root);
  const file = viteConfigFile(config.vite);
  return file === null ? null : { path: config.path ?? "/_whippet", config: file ?? null };
}

/**
 * Reads `--root <dir>` and the optional `--framework <module>` given by the dev command.
 *
 * @example
 * ```ts
 * childArgs(["--root", "/repo/site"]); // { root: "/repo/site", framework: undefined }
 * ```
 */
export function childArgs(argv: readonly string[]): { root: string; framework: string | undefined } {
  const value = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  return { root: value("--root") ?? process.cwd(), framework: value("--framework") };
}

/**
 * The child process: registers the `.whip` loader for the project, then starts the app with the framework core
 * (or the `--framework` module) and reports through `send`. Returns what {@link runChild} returns.
 *
 * @example
 * ```ts
 * await childMain(["--root", "/repo/site"], (message) => process.send?.(message));
 * ```
 */
export async function childMain(
  argv: readonly string[],
  send: (message: ChildMessage) => void,
): Promise<(() => void) | null> {
  const args = childArgs(argv);
  void plugin(whippetPlugin({ root: args.root, dev: true }));
  try {
    if (args.framework === undefined) return await runChild({ root: args.root, framework: defaultFramework }, send);
    return await runChild({ root: args.root, framework: await importFramework(args.framework) }, send);
  } catch (error) {
    send({ type: "error", problems: [describeError(error)] });
    return null;
  }
}

// Runs only as the dev command's child process, which the coverage of `bun test` (one process) cannot see; the
// dev server tests run it end to end, and `childMain` is tested directly.
if (import.meta.main) {
  // Exit with the dev command, also when it is killed without a chance to stop this process.
  process.on("disconnect", () => process.exit(0));
  await childMain(process.argv.slice(2), (message) => void process.send?.(message));
}
