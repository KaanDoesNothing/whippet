/**
 * Argument handling for `whippet dev`, `whippet build` and `whippet start`, loaded on demand by `src/cli.ts`.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { CliIo } from "../cli";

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
export function parseServeArgs(args: readonly string[], cwd: string, allowPort = true): ServeArgs | string {
  let root = cwd;
  let port: number | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    const value = args[i + 1];
    i += 1;
    if (arg === "--root" && value !== undefined) {
      root = resolve(cwd, value);
    } else if (arg === "--port" && allowPort) {
      port = Number(value);
      if (value === undefined || !/^\d+$/.test(value) || port > 65535) return "--port needs a number from 0 to 65535.";
    } else if (arg === "--root") {
      return "--root needs a folder.";
    } else {
      return `Unknown option ${arg}.`;
    }
  }
  if (!existsSync(root)) return `The folder ${root} does not exist.`;
  return port === undefined ? { root } : { root, port };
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
  // `whippet build --prerender` writes static HTML too (decision 0165); the flag exists for build only.
  const prerender = command === "build" && args.includes("--prerender");
  const rest = prerender ? args.filter((arg) => arg !== "--prerender") : args;
  const parsed = parseServeArgs(rest, io.cwd, command !== "build");
  if (typeof parsed === "string") {
    const options = command === "build" ? "[--prerender] " : "[--port <n>] ";
    io.stderr(`${parsed}\n\nUsage: whippet ${command} ${options}[--root <dir>]`);
    return 2;
  }
  if (command === "build") {
    const { runBuild } = await import("./build");
    return runBuild({ root: parsed.root, log: io.stdout, error: io.stderr, prerender });
  }
  if (command === "start") {
    const { runStart } = await import("./start");
    const app = await runStart({ ...parsed, error: io.stderr });
    if (app === null) return 1;
    await stop();
    await app.stop(true);
    return 0;
  }
  const { startDev } = await import("./dev");
  const dev = await startDev({ root: parsed.root, port: parsed.port ?? envPort(), log: io.stdout });
  await stop();
  await dev.close();
  return 0;
}
