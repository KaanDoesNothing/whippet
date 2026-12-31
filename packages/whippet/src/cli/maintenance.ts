/**
 * `whippet down [--secret <bypass>] [--retry <seconds>] [--message <text>]` and `whippet up` (decision 0585): take
 * the app down for maintenance and bring it back, through storage that every server process reads.
 */
import { resolve } from "node:path";
import type { CliIo } from "../cli";
import { loadConfig } from "../config";
import { createEngine } from "../engine";
import { goDown, goUp, maintenanceStorage, readMaintenance } from "../maintenance/state";
import { parseDuration } from "../session/duration";
import { parseServeArgs } from "./commands";

const USAGE =
  "Usage: whippet down [--secret <bypass>] [--retry <seconds>] [--message <text>] [--root <dir>]\n" +
  "       whippet up [--root <dir>]";

function usage(io: CliIo, command: string, message: string): number {
  io.stderr(`whippet ${command}: ${message}\n\n${USAGE}`);
  return 2;
}

/** Letters, digits, `-` and `_`, so the secret is one path segment that needs no encoding. */
const SECRET = /^[A-Za-z0-9_-]{8,128}$/;

/** Takes `--name value` out of `args`; `undefined` when absent, `null` when the value is missing. */
function take(args: string[], name: string): string | null | undefined {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const value = args[at + 1];
  args.splice(at, 2);
  return value === undefined || value.startsWith("--") ? null : value;
}

/**
 * Runs `whippet down` or `whippet up` and returns the exit code: 0 on success, 1 when storage failed, 2 for a
 * usage problem.
 *
 * @example
 * ```ts
 * await runMaintenanceCommand("down", ["--secret", "deploy-2026-12", "--retry", "60"], io);
 * await runMaintenanceCommand("up", [], io);
 * ```
 */
export async function runMaintenanceCommand(
  command: "down" | "up",
  args: readonly string[],
  io: CliIo,
): Promise<number> {
  const rest = [...args];
  const secret = take(rest, "--secret");
  const retry = take(rest, "--retry");
  const message = take(rest, "--message");
  if (command === "up" && (secret !== undefined || retry !== undefined || message !== undefined)) {
    return usage(io, command, "up takes only --root.");
  }
  if (secret === null || (secret !== undefined && !SECRET.test(secret))) {
    return usage(io, command, "--secret needs 8 to 128 letters, digits, - or _, such as deploy-2026-12.");
  }
  if (message === null) return usage(io, command, "--message needs a text.");
  let seconds: number | undefined;
  if (retry !== undefined) {
    try {
      seconds = parseDuration(/^\d+$/.test(retry ?? "") ? Number(retry) : (retry ?? ""), "--retry");
    } catch {
      return usage(io, command, '--retry needs seconds or a duration, such as 60 or "5m".');
    }
  }
  const parsed = parseServeArgs(rest, io.cwd, false);
  if (typeof parsed === "string") return usage(io, command, parsed);
  const config = await loadConfig(parsed.root);
  const root = resolve(parsed.root, config.root ?? ".");
  // Only storage is needed; outside the server, mail stays in memory whatever NODE_ENV says.
  const engine = createEngine(config, { root, buildId: () => command, production: false });
  try {
    const store = maintenanceStorage(engine.storage, root);
    if (command === "up") {
      const was = await goUp(store);
      io.stdout(was ? "whippet up: the app is live again." : "whippet up: the app was not down.");
      return 0;
    }
    const before = await readMaintenance(store);
    await goDown(store, {
      ...(secret === undefined ? {} : { secret }),
      ...(seconds === undefined ? {} : { retry: seconds }),
      ...(message === undefined ? {} : { message }),
    });
    io.stdout(`whippet down: the app ${before === null ? "is now" : "stays"} down for maintenance.`);
    if (secret !== undefined)
      io.stdout(`whippet down: open /${secret} once to get through; the cookie lasts 12 hours.`);
    io.stdout("whippet down: run whippet up to bring it back.");
    return 0;
  } catch (error) {
    io.stderr(`whippet ${command}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    await engine.stop();
  }
}
