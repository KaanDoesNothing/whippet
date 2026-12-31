/**
 * `whippet make <kind> <name> [--force] [--root <dir>]` and `whippet make:<kind>` (decisions 0580 to 0582): writes
 * new files from the templates, never over an existing file without `--force`, and prints what it created.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { CliIo } from "../../cli";
import { BUILT_IN, checkFiles } from "./kinds";
import type { MakeGenerator } from "./types";

function help(generators: readonly MakeGenerator[]): string {
  const rows = [
    ...generators.map(
      (generator) => [`${generator.kind} ${generator.usage ?? "<name>"}`, generator.description] as const,
    ),
    ["migration [name]", "The next migration from the models of app/db.ts (whippet make:migration)"] as const,
  ];
  const width = Math.max(...rows.map(([left]) => left.length)) + 2;
  return (
    "Usage: whippet make <kind> <name> [--force] [--root <dir>]\n       whippet make:<kind> <name> ...\n\nKinds:\n" +
    rows.map(([left, right]) => `  ${left.padEnd(width)}${right}`).join("\n") +
    "\n\nExisting files are never replaced without --force."
  );
}

interface Parsed {
  readonly name: string | undefined;
  readonly root: string;
  readonly force: boolean;
  readonly options: Record<string, string | true>;
}

function parse(args: readonly string[], cwd: string): Parsed | string {
  const names: string[] = [];
  const options: Record<string, string | true> = {};
  let root = cwd;
  let force = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    const next = args[i + 1];
    if (arg === "--force") force = true;
    else if (arg === "--root") {
      if (next === undefined) return "--root needs a folder.";
      root = resolve(cwd, next);
      i += 1;
    } else if (/^--[a-z][a-z-]*$/.test(arg)) {
      // `--event user-registered` is a value; `--dry` before another option or at the end is a flag.
      if (next !== undefined && !next.startsWith("--")) {
        options[arg.slice(2)] = next;
        i += 1;
      } else options[arg.slice(2)] = true;
    } else if (arg.startsWith("-")) return `unknown option ${arg}.`;
    else names.push(arg);
  }
  if (names.length > 1) return `one name at a time; got ${names.map((name) => JSON.stringify(name)).join(", ")}.`;
  if (!existsSync(root)) return `the folder ${root} does not exist.`;
  return { name: names[0], root, force, options };
}

/** The built-in generators and those modules add through the `make:generators` hook (decision 0582). */
async function generatorsOf(root: string, io: CliIo): Promise<MakeGenerator[]> {
  const generators = [...BUILT_IN];
  try {
    const { loadConfig } = await import("../../config");
    const { callHooks } = await import("../../modules/project");
    const config = await loadConfig(root);
    await callHooks(config, "make:generators", { generators });
  } catch (error) {
    // A project whose config does not load can still have files made; only module kinds are missing.
    io.stderr(
      `whippet make: the config did not load, so generators of modules are left out: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return generators;
}

/**
 * Runs `whippet make`: 0 when the files were written, 1 when one exists already (nothing is written then), 2 for a
 * usage problem. `kind` comes from `make:<kind>`, or is the first argument of `make`.
 *
 * @example
 * ```ts
 * await runMakeCommand(undefined, ["page", "blog/[slug]"], io); // writes app/pages/blog/[slug].whip
 * await runMakeCommand("listener", ["send-welcome", "--event", "user-registered"], io);
 * ```
 */
export async function runMakeCommand(kind: string | undefined, args: readonly string[], io: CliIo): Promise<number> {
  const rest = [...args];
  const chosen = kind ?? rest.shift();
  const parsed = parse(rest, io.cwd);
  if (chosen === "migration") {
    // The models are compared with the last migration by the data layer (decision 0554).
    const { runMakeMigration } = await import("../make");
    return runMakeMigration(kind === undefined ? args.slice(1) : args, io);
  }
  if (typeof parsed === "string") {
    io.stderr(`whippet make: ${parsed}\n\n${help(BUILT_IN)}`);
    return 2;
  }
  const generators = await generatorsOf(parsed.root, io);
  if (
    chosen === undefined ||
    chosen === "list" ||
    chosen === "--help" ||
    chosen === "-h" ||
    parsed.options.help === true
  ) {
    io.stdout(help(generators));
    return chosen === undefined ? 2 : 0;
  }
  const generator = generators.find((candidate) => candidate.kind === chosen);
  if (generator === undefined) {
    io.stderr(`whippet make: unknown kind "${chosen}".\n\n${help(generators)}`);
    return 2;
  }
  if (parsed.name === undefined) {
    io.stderr(
      `whippet make ${generator.kind}: name what to make: whippet make ${generator.kind} ${generator.usage ?? "<name>"}.`,
    );
    return 2;
  }
  const input = { name: parsed.name, options: parsed.options, root: parsed.root };
  const files = generator.files(input);
  const problem = typeof files === "string" ? files : checkFiles(generator.kind, files);
  if (typeof files === "string" || problem !== null) {
    io.stderr(`whippet make ${generator.kind}: ${problem ?? ""}`);
    return 2;
  }
  const taken = files.filter((file) => !file.ifMissing && existsSync(join(parsed.root, file.path)));
  if (taken.length > 0 && !parsed.force) {
    io.stderr(
      `whippet make ${generator.kind}: ${taken.map((file) => file.path).join(", ")} already exists. ` +
        "Nothing was written; pass --force to replace it.",
    );
    return 1;
  }
  for (const file of files) {
    const path = join(parsed.root, file.path);
    if (file.ifMissing === true && existsSync(path)) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.contents);
    const replaced = taken.includes(file) ? " (replaced)" : "";
    io.stdout(`whippet make: created ${file.path}${replaced}`);
  }
  const next = generator.next?.(input) ?? null;
  if (next !== null) io.stdout(`whippet make: ${next}`);
  return 0;
}
