#!/usr/bin/env bun
/**
 * The `whippet` command: `whippet dev`, `build`, `start`, `init`, `check`, `types` and `fmt`.
 *
 * `check` and `types` need the optional peer dependency `typescript`, so they are loaded on demand and the
 * command explains what to install when it is missing.
 */
import { relative } from "node:path";
import { ProjectError } from "./check/errors";
import { prepareCheck } from "./modules/registry";
import { projectAutoImports } from "./auto-imports/manifest";
import { formatDiagnostic } from "./compiler/codeframe";
import { asksForHelp, COMMAND_USAGE, hasUsage } from "./cli/usage";

/** Where the command writes, so tests can capture output. */
export interface CliIo {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

const USAGE = `Usage: whippet <command> [options] [paths...]

Commands:
  dev [--port <n>] [--root <dir>]     Serve the project, rebuild on change and reload open pages
  build [--prerender] [--root <dir>]  Bundle the project into dist/; --prerender also writes static HTML
    --compile [--target <t>]          Also compile dist/server (server.exe), one executable with everything
    --static [--spa]                  Only dist/public: every page prerendered (--spa: app shells), for a static host
    --static --without-server         The same, leaving out server routes, middleware and plugins, each listed
    --preset vercel                   Vercel's Build Output API in .vercel/output: static files and one Bun function
  start [--port <n>] [--root <dir>]   Serve the build in dist/ in production mode (PORT, HOST)
    --workers <n|auto>                Run n server processes sharing the port (Linux), restarted on crash
  init docker [--force] [--root <dir>]  Write a Dockerfile and .dockerignore for the project
  task run <name> [--payload <json>]  Run a task from app/tasks now; task list shows them
  flags list | set <name> on|off|clear [--for <id>]  Show or override feature flags in storage
  jobs work | list | failed | retry|flush <id>|--all  Run job workers, or show and fix the queue
  check [paths...]                    Compile and type-check .whip files and the TypeScript around them
  types [paths...]                    Write .whippet/types/**/*.d.whip.ts declarations for TypeScript importers
  fmt [--check] [paths...]            Format .whip files
  db migrate|rollback|status|fresh|seed|new <name>  Run, undo, list or create migrations; seed (app/db.ts)
  make:migration [name]               Write the next migration from the models of app/db.ts (defineData)
  make <kind> <name> [--force]        Write a page, component, model, job, policy, test... (make list shows all)
  ui init | add <names...> | list     Set up the shadcn/ui port and copy its components into the project
  console [--env <name>] [--force]    A REPL with the app loaded: config, storage, models, jobs
  down [--secret <s>] [--retry <seconds>]  Answer every route with 503 for maintenance; up brings the app back
  bench <url> [--duration <t>] [--concurrency <n>] [--max-p99 <t>]  Load-test a running app (bench --help)

Options of check and types:
  -p, --project <tsconfig.json>       TypeScript config to use (default: nearest to the first path)

Options of every command:
  -h, --help                          Show the command's usage (whippet --help: this help)

Whippet is an experiment: built out of curiosity to see what AI can do.`;

interface Parsed {
  readonly paths: string[];
  readonly project?: string;
}

function parseArgs(args: readonly string[]): Parsed | string {
  const paths: string[] = [];
  let project: string | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "-p" || arg === "--project") {
      project = args[i + 1];
      i += 1;
      if (project === undefined) return `${arg} needs a path to a tsconfig.json.`;
    } else if (arg.startsWith("-")) {
      return `Unknown option ${arg}.`;
    } else {
      paths.push(arg);
    }
  }
  return project === undefined ? { paths } : { paths, project };
}

function display(io: CliIo, path: string): string {
  const rel = relative(io.cwd, path).replaceAll("\\", "/");
  return rel === "" || rel.startsWith("../") || /^[A-Za-z]:/.test(rel) ? path : rel;
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? "" : "s"}`;
}

/** Loads the TypeScript-based commands, or explains how to install TypeScript. */
async function loadChecker(io: CliIo): Promise<typeof import("./check/index") | null> {
  try {
    return await import("./check/index");
  } catch (error) {
    if (error instanceof Error && /typescript/i.test(error.message)) {
      io.stderr("whippet check needs TypeScript. Install it with: bun add -d typescript");
      return null;
    }
    throw error;
  }
}

const TYPES_HINT = `To give TypeScript importers these types, add to compilerOptions in tsconfig.json:
  "allowArbitraryExtensions": true,
  "rootDirs": [".", ".whippet/types"]`;

async function runCheck(args: Parsed, io: CliIo): Promise<number> {
  const checker = await loadChecker(io);
  if (checker === null) return 2;
  const options = { cwd: io.cwd, paths: args.paths, ...(args.project === undefined ? {} : { project: args.project }) };
  // Layers and modules list their folders and types under .whippet/ for the checker (decision 0438).
  const problem = await prepareCheck(io.cwd);
  if (problem !== null)
    io.stderr(`whippet check: the config did not load, so layers and modules are not checked: ${problem}`);
  // Auto-imports for the checker's shadows, from the config and what modules registered (decision 0447).
  try {
    await projectAutoImports(io.cwd);
  } catch (error) {
    io.stderr(`whippet check: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  const result = checker.check(options);
  // Declarations are only useful once the project has opted in through `rootDirs` (decision 0051).
  if (checker.typesConfigured(result.project)) checker.writeTypes(result.project);
  for (const message of result.global) io.stdout(message);
  for (const file of result.files) {
    for (const diagnostic of file.diagnostics) {
      io.stdout(`${formatDiagnostic(diagnostic, file.source, display(io, file.path))}\n`);
    }
  }
  const problems = result.errors + result.warnings;
  if (problems === 0) {
    io.stdout(`whippet check: no problems in ${plural(result.checked, ".whip file")}.`);
    return 0;
  }
  const files = plural(result.files.length, "file");
  io.stdout(
    `whippet check: found ${plural(result.errors, "error")} and ${plural(result.warnings, "warning")} in ${files}.`,
  );
  return result.errors > 0 ? 1 : 0;
}

async function runTypes(args: Parsed, io: CliIo): Promise<number> {
  const checker = await loadChecker(io);
  if (checker === null) return 2;
  const project = checker.loadProject({
    cwd: io.cwd,
    paths: args.paths,
    ...(args.project === undefined ? {} : { project: args.project }),
  });
  const result = checker.writeTypes(project);
  for (const path of result.skipped)
    io.stderr(`whippet types: skipped ${display(io, path)}: it is outside ${project.rootDir}.`);
  io.stdout(
    `whippet types: wrote ${plural(result.written.length, "declaration")} to ${display(io, `${project.rootDir}/.whippet/types`)}.`,
  );
  if (!result.configured) io.stdout(TYPES_HINT);
  return 0;
}

/** `whippet fmt` lives in `src/fmt.ts`, next to the formatter it drives; loaded on demand like the checker. */
async function runFmt(args: readonly string[], io: CliIo): Promise<number> {
  const { runFmt: run } = await import("./fmt");
  return run([...args], { out: io.stdout, err: io.stderr, cwd: io.cwd });
}

/**
 * Runs the `whippet` command with `args` (without the program name) and returns the exit code: 0 for
 * success, 1 when errors were found, 2 for a usage problem.
 *
 * @example
 * ```ts
 * const code = await main(["check", "views"], { cwd: process.cwd(), stdout: console.log, stderr: console.error });
 * process.exit(code);
 * ```
 */
export async function main(args: readonly string[], io: CliIo): Promise<number> {
  const [command, ...rest] = args;
  if (command === undefined || command === "-h" || command === "--help" || command === "help") {
    io.stdout(USAGE);
    return command === undefined ? 2 : 0;
  }
  // `whippet <command> --help`: fmt, make, ui and bench print their own help; the others print their usage line.
  if (hasUsage(command) && asksForHelp(rest)) {
    io.stdout(COMMAND_USAGE[command]);
    return 0;
  }
  if (command === "fmt") return runFmt(rest, io);
  if (command === "db") {
    const { runDbCommand } = await import("./cli/db");
    return runDbCommand(rest, io);
  }
  if (command === "make:migration") {
    const { runMakeMigration } = await import("./cli/make");
    return runMakeMigration(rest, io);
  }
  if (command === "make" || command.startsWith("make:")) {
    const { runMakeCommand } = await import("./cli/generate/run");
    return runMakeCommand(command === "make" ? undefined : command.slice("make:".length), rest, io);
  }
  if (command === "ui") {
    const { runUiCommand } = await import("./cli/ui/run");
    return runUiCommand(rest, io);
  }
  if (command === "console") {
    const { runConsole } = await import("./cli/console");
    return runConsole(rest, io);
  }
  if (command === "down" || command === "up") {
    const { runMaintenanceCommand } = await import("./cli/maintenance");
    return runMaintenanceCommand(command, rest, io);
  }
  if (command === "task") {
    const { runTaskCommand } = await import("./cli/task");
    return runTaskCommand(rest, io);
  }
  if (command === "jobs") {
    const { runJobsCommand } = await import("./cli/jobs");
    return runJobsCommand(rest, io);
  }
  if (command === "bench") {
    const { runBenchCommand } = await import("./cli/bench/run");
    return runBenchCommand(rest, io);
  }
  if (command === "flags") {
    const { runFlagsCommand } = await import("./cli/flags");
    return runFlagsCommand(rest, io);
  }
  if (command === "init") {
    const { runInitCommand } = await import("./cli/commands");
    return runInitCommand(rest, io);
  }
  if (command === "dev" || command === "build" || command === "start") {
    const { runServeCommand } = await import("./cli/commands");
    return runServeCommand(command, rest, io);
  }
  if (command !== "check" && command !== "types") {
    io.stderr(`whippet: unknown command "${command}". Run whippet help to see the commands.\n\n${USAGE}`);
    return 2;
  }
  const parsed = parseArgs(rest);
  if (typeof parsed === "string") {
    io.stderr(`whippet ${command}: ${parsed}\n\n${USAGE}`);
    return 2;
  }
  try {
    return await (command === "check" ? runCheck(parsed, io) : runTypes(parsed, io));
  } catch (error) {
    // A missing config file and the like: say what is wrong instead of printing a stack trace.
    if (!(error instanceof ProjectError)) throw error;
    io.stderr(`whippet ${command}: ${error.message}`);
    return 2;
  }
}

if (import.meta.main) {
  const code = await main(process.argv.slice(2), {
    cwd: process.cwd(),
    stdout: (text) => {
      console.log(text);
    },
    stderr: (text) => {
      console.error(text);
    },
  });
  process.exit(code);
}
