/**
 * `whippet ui init | add | list` (decision 0662): the shadcn/ui port's command, loaded on demand by `src/cli.ts`.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CliIo } from "../../cli";
import { BASE_COLORS, isBaseColor } from "../../ui/shadcn/themes";
import { addComponents } from "./add";
import { readUiConfig } from "./config";
import { initProject } from "./init";
import { builtInRegistry, remoteRegistry, type RegistrySource } from "./registry";

/** The help of `whippet ui`. */
export const UI_USAGE = `Usage: whippet ui <command> [options]

Commands:
  init [--base-color <name>] [--css <path>] [--force]
                       Write the shadcn/ui theme into the Tailwind input, turn on tailwind and colorMode in
                       whippet.config.ts, and write whippet-ui.json (--force replaces it)
  add <names...> [--all] [--overwrite] [--yes]
                       Copy components, and the ones they need, into app/components/ui
  list                 Show the components of the registry

Options:
  --registry <url>     A registry in shadcn/ui's JSON format over HTTPS (default: the built-in one)
  --root <dir>         The project folder (default: the current folder)

Base colors: ${Object.keys(BASE_COLORS).join(", ")}.`;

interface Parsed {
  readonly words: string[];
  readonly flags: Set<string>;
  readonly values: Map<string, string>;
}

const VALUE_FLAGS = new Set(["--registry", "--root", "--base-color", "--css"]);
const BOOLEAN_FLAGS = new Set(["--all", "--overwrite", "--yes", "--force"]);

function parse(args: readonly string[]): Parsed | string {
  const words: string[] = [];
  const flags = new Set<string>();
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (VALUE_FLAGS.has(arg)) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith("--")) return `${arg} needs a value.`;
      values.set(arg, value);
      i += 1;
    } else if (BOOLEAN_FLAGS.has(arg)) flags.add(arg);
    else if (arg.startsWith("-")) return `unknown option ${arg}.`;
    else words.push(arg);
  }
  return { words, flags, values };
}

/**
 * Runs `whippet ui`: 0 on success, 1 when something could not be done, 2 for a usage error.
 *
 * @example
 * ```ts
 * await runUiCommand(["add", "button", "card"], { cwd: process.cwd(), stdout: console.log, stderr: console.error });
 * ```
 */
export async function runUiCommand(
  args: readonly string[],
  io: CliIo,
  options: { readonly source?: RegistrySource } = {},
): Promise<number> {
  const [command, ...rest] = args;
  const usage = (message: string): number => {
    io.stderr(`whippet ui: ${message}\n\n${UI_USAGE}`);
    return 2;
  };
  if (command === undefined || command === "help" || command === "--help" || command === "-h") {
    io.stdout(UI_USAGE);
    return command === undefined ? 2 : 0;
  }
  const parsed = parse(rest);
  if (typeof parsed === "string") return usage(parsed);
  const root = resolve(io.cwd, parsed.values.get("--root") ?? ".");
  if (!existsSync(root)) return usage(`the folder ${root} does not exist.`);
  let config;
  try {
    config = readUiConfig(root);
  } catch (error) {
    io.stderr(`whippet ui: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  if (command === "init") {
    if (parsed.words.length > 0) return usage(`init takes no names; got ${parsed.words.join(" ")}.`);
    const base = parsed.values.get("--base-color") ?? config.baseColor;
    if (!isBaseColor(base))
      return usage(`unknown base color "${base}". Use one of: ${Object.keys(BASE_COLORS).join(", ")}.`);
    const css = parsed.values.get("--css") ?? config.css;
    return initProject(root, { ...config, baseColor: base, css }, parsed.flags.has("--force"), io);
  }

  const registry = parsed.values.get("--registry") ?? config.registry;
  let source: RegistrySource;
  if (options.source !== undefined) source = options.source;
  else if (registry === null) source = builtInRegistry();
  else {
    const remote = remoteRegistry(registry);
    if (typeof remote === "string") return usage(remote);
    source = remote;
  }

  try {
    if (command === "list") {
      const entries = await source.list();
      const width = Math.max(0, ...entries.map((entry) => entry.name.length)) + 2;
      for (const entry of entries) {
        const installed =
          entry.targets.length > 0 &&
          entry.targets.every((target) => existsSync(join(root, config.ui, target.replace(/^@ui\//, ""))));
        io.stdout(`${entry.name.padEnd(width)}${entry.description}${installed ? " (added)" : ""}`);
      }
      return 0;
    }
    if (command === "add") {
      const names = parsed.flags.has("--all") ? (await source.list()).map((entry) => entry.name) : parsed.words;
      if (names.length === 0)
        return usage("name the components to add, as in whippet ui add button card, or pass --all.");
      return await addComponents(
        source,
        names,
        {
          root,
          ui: config.ui,
          css: config.css,
          overwrite: parsed.flags.has("--overwrite"),
          yes: parsed.flags.has("--yes"),
        },
        io,
      );
    }
  } catch (error) {
    io.stderr(`whippet ui: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  return usage(`unknown command "${command}".`);
}
