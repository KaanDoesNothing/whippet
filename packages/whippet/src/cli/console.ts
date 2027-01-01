/**
 * `whippet console [--env <name>] [--force] [--root <dir>]` (decision 0587): a REPL with the app loaded: runtime
 * config, storage, the logger, the database of `app/db.ts`, the models of `app/models`, the jobs of `app/jobs` and
 * `enqueue`, `emit` and `runTask`. History is kept in `.whippet/console_history`. Production is refused without
 * `--force`, because everything typed runs against real data.
 */
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import repl from "node:repl";
import { pathToFileURL } from "node:url";
import type { CliIo } from "../cli";
import { importInProject } from "../db/root";
import { parseServeArgs } from "./commands";
import { COMMAND_USAGE } from "./usage";

const USAGE = COMMAND_USAGE.console;

/** Where the history goes, relative to the project root. */
export const HISTORY_FILE = ".whippet/console_history";

/**
 * Options of {@link runConsole}; the streams are for tests.
 *
 * @example
 * ```ts
 * const options: ConsoleOptions = { input: process.stdin, output: process.stdout };
 * ```
 */
export interface ConsoleOptions {
  readonly input?: NodeJS.ReadableStream;
  readonly output?: NodeJS.WritableStream;
}

/** `user-reports.ts` → `userReports`. */
const camel = (file: string): string =>
  file.replace(/\.ts$/, "").replaceAll(/[-_.]+([a-z0-9])/gi, (_, letter: string) => letter.toUpperCase());

const isModel = (value: unknown): boolean =>
  typeof value === "object" && value !== null && "columns" in value && "primaryKey" in value && "schema" in value;

/** Imports every `.ts` file of a folder; returns `{ camelName: module }`. */
async function importFolder(dir: string): Promise<Record<string, Record<string, unknown>>> {
  if (!existsSync(dir)) return {};
  const out: Record<string, Record<string, unknown>> = {};
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
    .sort()) {
    const module: unknown = await import(pathToFileURL(join(dir, file)).href);
    // A module namespace object holds the file's exports by name.
    out[camel(file)] = module as Record<string, unknown>;
  }
  return out;
}

const ENV = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * Runs `whippet console` and returns the exit code once the REPL closes: 0 after `.exit` or Ctrl+D, 1 when the
 * app failed to load, 2 for a usage problem or a refused production environment.
 *
 * @example
 * ```ts
 * await runConsole(["--env", "staging"], io);
 * ```
 */
export async function runConsole(args: readonly string[], io: CliIo, options: ConsoleOptions = {}): Promise<number> {
  const rest = [...args];
  const force = rest.includes("--force");
  if (force) rest.splice(rest.indexOf("--force"), 1);
  let env = Bun.env.NODE_ENV ?? "development";
  const at = rest.indexOf("--env");
  if (at >= 0) {
    env = rest[at + 1] ?? "";
    rest.splice(at, 2);
    if (!ENV.test(env)) {
      io.stderr(`whippet console: --env needs a name such as development, staging or production.\n\n${USAGE}`);
      return 2;
    }
  }
  const parsed = parseServeArgs(rest, io.cwd, false);
  if (typeof parsed === "string") {
    io.stderr(`whippet console: ${parsed}\n\n${USAGE}`);
    return 2;
  }
  if (env === "production" && !force) {
    io.stderr(
      "whippet console: refusing to open a console on production, where every line runs against real data. " +
        "Pass --force if you mean it.",
    );
    return 2;
  }
  // The environment the app's config and `.env` files see; set before the config is imported.
  Bun.env.NODE_ENV = env;
  await import("../register");
  const { loadConfig } = await import("../config");
  const { createEngine } = await import("../engine");
  let engine: Awaited<ReturnType<typeof createEngine>>;
  const context: Record<string, unknown> = {};
  try {
    const config = await loadConfig(parsed.root);
    const root = resolve(parsed.root, config.root ?? ".");
    engine = createEngine(config, { root, buildId: () => "console", production: env === "production" });
    const { enqueue } = await import("../jobs/index");
    const { emit } = await import("../events/index");
    const { runTask } = await import("../tasks/task");
    Object.assign(context, {
      whippet: config,
      config: engine.config,
      storage: engine.storage,
      log: engine.log,
      enqueue,
      emit,
      runTask,
    });
    const dbFile = ["app/db.ts", "app/db/index.ts"].map((name) => join(root, name)).find((path) => existsSync(path));
    if (dbFile !== undefined) {
      const module: unknown = await importInProject(root, () => import(pathToFileURL(dbFile).href));
      context.db = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
    }
    const models: Record<string, unknown> = {};
    for (const exports of Object.values(await importFolder(join(root, "app/models")))) {
      for (const [name, value] of Object.entries(exports)) if (isModel(value)) models[name] = value;
    }
    const jobs: Record<string, unknown> = {};
    for (const [name, exports] of Object.entries(await importFolder(join(root, "app/jobs"))))
      jobs[name] = exports.default;
    Object.assign(context, models, { models, jobs });
    mkdirSync(join(root, ".whippet"), { recursive: true });
    context.root = root;
  } catch (error) {
    io.stderr(`whippet console: the app did not load: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const names = Object.keys(context).sort().join(", ");
  io.stdout(`whippet console: ${env}. In scope: ${names}. Type .exit or press Ctrl+D to leave.`);
  const server = repl.start({
    prompt: `whippet(${env})> `,
    input: options.input ?? process.stdin,
    output: options.output ?? process.stdout,
    terminal: options.input === undefined ? process.stdin.isTTY : false,
  });
  Object.assign(server.context, context);
  const root = String(context.root);
  server.setupHistory(join(root, HISTORY_FILE), (error) => {
    if (error !== null) io.stderr(`whippet console: no history: ${error.message}`);
  });
  await new Promise<void>((done) => {
    server.on("exit", () => {
      done();
    });
  });
  // Storage, files and connections close before the process ends, so nothing is half-written.
  await engine.stop();
  const db = context.db;
  const close: unknown = typeof db === "object" && db !== null ? Reflect.get(db, "close") : undefined;
  // A database of whippet-lang/db or /data closes with no arguments; anything else app/db.ts exports is left open.
  if (typeof close === "function") await Promise.resolve((close as () => unknown).call(db));
  return 0;
}
