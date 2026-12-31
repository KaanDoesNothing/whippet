/**
 * `whippet flags list` and `whippet flags set <name> on|off|clear [--for <identity>]` (decision 0548): reads and
 * changes flag overrides in the project's storage without starting the server. Overrides reach a running server
 * only through storage both share, so the command refuses to write to memory storage.
 */
import { resolve } from "node:path";
import type { CliIo } from "../cli";
import { loadConfig } from "../config";
import { createEngine } from "../engine";
import { currentFlags, FLAGS_BASE } from "../flags/store";
import { parseServeArgs } from "./commands";

const USAGE =
  "Usage: whippet flags list [--root <dir>]\n" +
  "       whippet flags set <name> on|off|clear [--for <identity>] [--root <dir>]";

function usage(io: CliIo, message: string): number {
  io.stderr(`whippet flags: ${message}\n\n${USAGE}`);
  return 2;
}

const VALUES: Readonly<Record<string, boolean | null>> = { on: true, off: false, clear: null };

/**
 * Runs `whippet flags <list|set> ...` and returns the exit code: 0 on success, 1 when the change could not be
 * stored or the flag is unknown, 2 for a usage problem.
 *
 * @example
 * ```ts
 * const code = await runFlagsCommand(["set", "newCheckout", "on"], io);
 * ```
 */
export async function runFlagsCommand(args: readonly string[], io: CliIo): Promise<number> {
  const [action, ...rest] = args;
  if (action !== "list" && action !== "set") return usage(io, `unknown action ${action ?? "(none)"}.`);
  let name: string | undefined;
  let value: boolean | null = null;
  let identity: string | undefined;
  if (action === "set") {
    name = rest.shift();
    const word = rest.shift() ?? "";
    if (name === undefined || name.startsWith("-")) return usage(io, "name the flag to set.");
    if (!Object.hasOwn(VALUES, word)) return usage(io, "say on, off or clear.");
    value = VALUES[word] ?? null;
    const at = rest.indexOf("--for");
    if (at >= 0) {
      identity = rest[at + 1];
      if (identity === undefined || identity === "") return usage(io, "--for needs an identity.");
      rest.splice(at, 2);
    }
  }
  const parsed = parseServeArgs(rest, io.cwd, false);
  if (typeof parsed === "string") return usage(io, parsed);
  const config = await loadConfig(parsed.root);
  const root = resolve(parsed.root, config.root ?? ".");
  // Not the server: the mailer keeps messages in memory, whatever NODE_ENV says.
  const engine = createEngine(config, { root, buildId: () => "flags", production: false });
  try {
    const flags = currentFlags();
    const names = Object.keys(flags?.definitions ?? {});
    if (flags === null || names.length === 0) {
      io.stdout("whippet flags: no flags in whippet.config.ts.");
      return action === "list" ? 0 : 1;
    }
    // Mounts come longest first, so the first that covers `flags:` is the one that stores overrides.
    const mount = engine.storage.mounts.find(
      (candidate) => candidate.base === "" || `${FLAGS_BASE}:`.startsWith(`${candidate.base}:`),
    );
    const memory = mount === undefined || mount.driver === "memory";
    if (action === "list") {
      await flags.reload();
      for (const flag of names) {
        const override = flags.override(flag);
        const identities = Object.entries(override?.identities ?? {}).map(([who, on]) => `${who}=${on ? "on" : "off"}`);
        const shown = override?.value === null || override === null ? "rules" : override.value ? "on" : "off";
        io.stdout(`${flag}: ${shown}${identities.length === 0 ? "" : ` (${identities.join(", ")})`}`);
      }
      if (memory) io.stdout("whippet flags: storage for flags is in memory, so no overrides are kept.");
      return 0;
    }
    if (memory) {
      io.stderr(
        "whippet flags: flags are stored in memory, which the server does not share. Mount a driver at `flags` in " +
          'the storage option, such as storage: { flags: { driver: "fs", base: ".whippet/flags" } }.',
      );
      return 1;
    }
    await flags.set(name ?? "", value, identity);
    const target = identity ?? "everyone";
    io.stdout(
      `whippet flags: ${name ?? ""} ${value === null ? "follows its rules" : value ? "is on" : "is off"} for ${target}.`,
    );
    return 0;
  } catch (error) {
    io.stderr(`whippet flags: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    await engine.stop();
  }
}
