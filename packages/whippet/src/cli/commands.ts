/**
 * Argument handling for `whippet dev`, `whippet build` and `whippet start`, loaded on demand by `src/cli.ts`.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { CliIo } from "../cli";
import { COMPILE_TARGETS, isCompileTarget } from "./compile-targets";
import { startupMessage } from "./startup-error";
import { parseWorkers, type WorkersOption } from "./supervisor";
import { COMMAND_USAGE } from "./usage";

/**
 * Options shared by the three commands.
 *
 * @example
 * ```ts
 * parseServeArgs(["--port", "8080"], "/repo/site"); // { root: "/repo/site", port: 8080 }
 * ```
 */
export interface ServeArgs {
  readonly root: string;
  readonly port?: number;
  /** `whippet start --workers <n|auto>` (decision 0700). */
  readonly workers?: WorkersOption;
}

/**
 * Reads `--root <dir>` (relative to `cwd`) and, when `allowPort`, `--port <n>`. Returns a message for anything
 * else.
 *
 * @example
 * ```ts
 * parseServeArgs(["--root", "site"], "/repo"); // { root: "/repo/site" }
 * parseServeArgs(["--port", "x"], "/repo"); // "--port needs a number from 0 to 65535."
 * ```
 */
export function parseServeArgs(
  args: readonly string[],
  cwd: string,
  allowPort = true,
  allowWorkers = false,
): ServeArgs | string {
  let root = cwd;
  let port: number | undefined;
  let workers: WorkersOption | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    const value = args[i + 1];
    i += 1;
    if (arg === "--root" && value !== undefined) {
      root = resolve(cwd, value);
    } else if (arg === "--port" && allowPort) {
      port = Number(value);
      if (value === undefined || !/^\d+$/.test(value) || port > 65535) return "--port needs a number from 0 to 65535.";
    } else if (arg === "--workers" && allowWorkers) {
      const parsed = parseWorkers(value);
      if (typeof parsed === "string") return parsed;
      workers = parsed;
    } else if (arg === "--root") {
      return "--root needs a folder.";
    } else {
      return `Unknown option ${arg}.`;
    }
  }
  if (!existsSync(root)) return `The folder ${root} does not exist.`;
  return { root, ...(port === undefined ? {} : { port }), ...(workers === undefined ? {} : { workers }) };
}

/**
 * Resolves on the first SIGINT (Ctrl+C) or SIGTERM.
 *
 * @example
 * ```ts
 * await untilStopped();
 * await server.close();
 * ```
 */
export function untilStopped(): Promise<void> {
  return new Promise((done) => {
    const stop = (): void => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      done();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}

/** The values of `whippet build --preset`: hosts whose own output format the build writes (decision 0780). */
export const PRESETS = ["vercel"] as const;

/**
 * A `--preset` value.
 *
 * @example
 * ```ts
 * const preset: Preset = "vercel";
 * ```
 */
export type Preset = (typeof PRESETS)[number];

function isPreset(value: string): value is Preset {
  return PRESETS.some((preset) => preset === value);
}

/**
 * The deploy flags of `whippet build`, and the arguments left for {@link parseServeArgs}.
 *
 * @example
 * ```ts
 * const flags: DeployArgs = { mode: "compile", target: "bun-linux-x64", prerender: false, rest: [] };
 * ```
 */
export interface DeployArgs {
  /** `server`: the usual build; `compile`: also an executable (0300); `static`: only `dist/public` (0302). */
  readonly mode: "server" | "compile" | "static";
  /** `--spa` with `--static`: every page as a shell, with a `200.html` fallback (decision 0508). */
  readonly spa?: boolean;
  /** `--without-server` with `--static`: build even with server parts, which the site will not have (0920). */
  readonly withoutServer?: boolean;
  readonly target?: Bun.Build.CompileTarget;
  /** `--preset vercel`: Vercel's Build Output API in `.vercel/output` (decision 0780). */
  readonly preset?: Preset;
  readonly prerender: boolean;
  readonly rest: readonly string[];
}

/**
 * Reads `--prerender`, `--compile`, `--target <t>`, `--static`, `--spa`, `--without-server` and `--preset <name>` out of the arguments of
 * `whippet build`.
 * Returns a message for a combination that makes no sense.
 *
 * @example
 * ```ts
 * parseDeployArgs(["--compile", "--target", "bun-linux-x64"]); // { mode: "compile", target: "bun-linux-x64", ... }
 * parseDeployArgs(["--static", "--compile"]); // "--static and --compile cannot be combined: ..."
 * ```
 */
export function parseDeployArgs(args: readonly string[]): DeployArgs | string {
  const rest: string[] = [];
  let prerender = false;
  let compile = false;
  let isStatic = false;
  let spa = false;
  let withoutServer = false;
  let target: string | undefined;
  let preset: string | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--prerender") prerender = true;
    else if (arg === "--compile") compile = true;
    else if (arg === "--static") isStatic = true;
    else if (arg === "--spa") spa = true;
    else if (arg === "--without-server") withoutServer = true;
    else if (arg === "--target") {
      target = args[i + 1];
      i += 1;
      if (target === undefined) return `--target needs one of: ${COMPILE_TARGETS.join(", ")}.`;
    } else if (arg === "--preset") {
      preset = args[i + 1];
      i += 1;
      if (preset === undefined) return `--preset needs one of: ${PRESETS.join(", ")}.`;
    } else rest.push(arg);
  }
  if (isStatic && compile) return "--static and --compile cannot be combined: a static site has no server to compile.";
  if (target !== undefined && !compile) return "--target needs --compile.";
  if (spa && !isStatic) return "--spa needs --static: an SPA build is a static site whose pages are shells.";
  if (withoutServer && !isStatic) return "--without-server needs --static: only a static site leaves out the server.";
  if (target !== undefined && !isCompileTarget(target)) {
    return `Unknown --target ${target}. Use one of: ${COMPILE_TARGETS.join(", ")}.`;
  }
  if (preset !== undefined && !isPreset(preset))
    return `Unknown --preset ${preset}. Use one of: ${PRESETS.join(", ")}.`;
  if (preset !== undefined && (compile || isStatic)) {
    return "--preset cannot be combined with --compile or --static: the preset writes its own output.";
  }
  const mode: DeployArgs["mode"] = isStatic ? "static" : compile ? "compile" : "server";
  const base = spa ? { mode, prerender, rest, spa } : { mode, prerender, rest };
  const flags = withoutServer ? { ...base, withoutServer } : base;
  const withPreset = preset === undefined ? flags : { ...flags, preset };
  return target === undefined ? withPreset : { ...withPreset, target };
}

function usage(command: "dev" | "build" | "start", message: string, io: CliIo): number {
  io.stderr(`whippet ${command}: ${message}

${COMMAND_USAGE[command]}`);
  return 2;
}

/**
 * Runs `start`; a port already in use or a failed startup check (decision 0875) becomes a short message on stderr
 * and `null` instead of a stack trace.
 */
async function startOrExplain<Server>(
  start: () => Promise<Server>,
  command: "whippet dev" | "whippet start",
  io: CliIo,
): Promise<Server | null> {
  try {
    return await start();
  } catch (error) {
    const message = startupMessage(error, command);
    if (message === null) throw error;
    io.stderr(message);
    return null;
  }
}

function envPort(): number {
  const port = Number(Bun.env.PORT ?? "3000");
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : 3000;
}

/**
 * Runs `whippet dev`, `build` or `start` and returns the exit code. `dev` and `start` resolve only after the
 * server stops (`stop`, which defaults to Ctrl+C).
 *
 * @example
 * ```ts
 * const code = await runServeCommand("build", [], io);
 * ```
 */
export async function runServeCommand(
  command: "dev" | "build" | "start",
  args: readonly string[],
  io: CliIo,
  stop: () => Promise<void> = untilStopped,
): Promise<number> {
  // `whippet build --prerender` writes static HTML too (decision 0165); `--compile [--target <t>]` and `--static`
  // are the deploy outputs of decisions 0300 and 0302. The flags exist for build only.
  const deploy = command === "build" ? parseDeployArgs(args) : { rest: args };
  if (typeof deploy === "string") return usage(command, deploy, io);
  const parsed = parseServeArgs(deploy.rest, io.cwd, command !== "build", command === "start");
  if (typeof parsed === "string") return usage(command, parsed, io);
  if (command === "build" && "mode" in deploy) {
    const options = { root: parsed.root, log: io.stdout, error: io.stderr, prerender: deploy.prerender };
    if (deploy.mode === "static") {
      const { runStaticBuild } = await import("./static");
      const spa = deploy.spa === true ? { ...options, spa: true } : options;
      return runStaticBuild(deploy.withoutServer === true ? { ...spa, withoutServer: true } : spa);
    }
    if (deploy.preset === "vercel") {
      const { runVercelBuild } = await import("./vercel/output");
      return runVercelBuild(options);
    }
    const { runBuild } = await import("./build");
    const code = await runBuild(options);
    if (code !== 0 || deploy.mode !== "compile") return code;
    const { compileExecutable } = await import("./compile");
    return compileExecutable({ ...options, ...(deploy.target === undefined ? {} : { target: deploy.target }) });
  }
  if (command === "start") {
    // Several processes sharing the port (decision 0700): `--workers`, else `WHIPPET_WORKERS`.
    const { requestedWorkers } = await import("./workers");
    const fromEnv = requestedWorkers([], Bun.env);
    if (typeof fromEnv === "string" && parsed.workers === undefined) return usage(command, fromEnv, io);
    const workers = parsed.workers ?? (typeof fromEnv === "string" ? undefined : fromEnv);
    if (workers !== undefined) {
      const { runStartWorkers } = await import("./start");
      return runStartWorkers({ ...parsed, workers, log: io.stdout, error: io.stderr, until: stop });
    }
    const { runStart } = await import("./start");
    const app = await startOrExplain(() => runStart({ ...parsed, error: io.stderr }), "whippet start", io);
    if (app === null) return 1;
    await stop();
    // Requests in flight finish first (decision 0304).
    const { shutdownTimeout, stopGracefully } = await import("./shutdown");
    await stopGracefully(app, shutdownTimeout(process.env));
    return 0;
  }
  const { startDev } = await import("./dev");
  const dev = await startOrExplain(
    () => startDev({ root: parsed.root, port: parsed.port ?? envPort(), log: io.stdout }),
    "whippet dev",
    io,
  );
  if (dev === null) return 1;
  await stop();
  await dev.close();
  return 0;
}

/**
 * Runs `whippet init <what>` and returns the exit code. `docker` writes a `Dockerfile` and `.dockerignore`
 * (decision 0305); `--force` replaces existing ones.
 *
 * @example
 * ```ts
 * const code = await runInitCommand(["docker", "--force"], io);
 * ```
 */
export async function runInitCommand(args: readonly string[], io: CliIo): Promise<number> {
  const [what, ...rest] = args;
  const force = rest.includes("--force");
  const parsed = parseServeArgs(
    rest.filter((arg) => arg !== "--force"),
    io.cwd,
    false,
  );
  if (what !== "docker" || typeof parsed === "string") {
    const message = typeof parsed === "string" ? parsed : `Unknown init target ${what ?? "(none)"}.`;
    io.stderr(`whippet init: ${message}\n\n${COMMAND_USAGE.init}`);
    return 2;
  }
  const { runInitDocker } = await import("./docker");
  return runInitDocker({ root: parsed.root, force, log: io.stdout, error: io.stderr });
}
