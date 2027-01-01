/**
 * The usage of each `whippet` command that has no help screen of its own, in one place: the command prints it after
 * a usage error, `whippet <command> --help` prints it, and the docs test compares it with the CLI reference page.
 * Plain strings, so `src/cli.ts` reads them without loading the commands.
 */

/**
 * Usage lines by command. `fmt`, `make`, `ui` and `bench` print their own help.
 *
 * @example
 * ```ts
 * COMMAND_USAGE.start; // "Usage: whippet start [--port <n>] [--workers <n|auto>] [--root <dir>]"
 * ```
 */
export const COMMAND_USAGE = {
  dev: "Usage: whippet dev [--port <n>] [--root <dir>]",
  build:
    "Usage: whippet build [--prerender] [--compile [--target <t>] | --static [--spa] [--without-server] | --preset vercel] [--root <dir>]",
  start: "Usage: whippet start [--port <n>] [--workers <n|auto>] [--root <dir>]",
  init: "Usage: whippet init docker [--force] [--root <dir>]",
  check: "Usage: whippet check [-p, --project <tsconfig.json>] [paths...]",
  types: "Usage: whippet types [-p, --project <tsconfig.json>] [paths...]",
  console: "Usage: whippet console [--env <name>] [--force] [--root <dir>]",
  down:
    "Usage: whippet down [--secret <bypass>] [--retry <seconds>] [--message <text>] [--root <dir>]\n" +
    "       whippet up [--root <dir>]",
  up:
    "Usage: whippet down [--secret <bypass>] [--retry <seconds>] [--message <text>] [--root <dir>]\n" +
    "       whippet up [--root <dir>]",
  task: "Usage: whippet task run <name> [--payload <json>] [--root <dir>]\n       whippet task list [--root <dir>]",
  jobs:
    "Usage: whippet jobs work [--workers <n>] [--queue <a,b>] [--root <dir>]\n" +
    "       whippet jobs list|failed [--root <dir>]\n" +
    "       whippet jobs retry|flush <id>|--all [--root <dir>]",
  flags:
    "Usage: whippet flags list [--root <dir>]\n" +
    "       whippet flags set <name> on|off|clear [--for <identity>] [--root <dir>]",
  db: `Usage: whippet db <command> [--root <dir>]

Commands:
  migrate          Apply pending migrations from app/db/migrations
  rollback         Undo the last migration with its down part (--steps <n> for more)
  status           List migrations and whether each is applied
  fresh            Drop every table and migrate again (refused in production without --force)
  seed             Run app/db/seed.ts (needs app/db.ts to export defineData)
  new <name>       Create the next migration file (--ts for a TypeScript one)`,
  "make:migration": `Usage: whippet make:migration [name] [--root <dir>]

Compares the models of app/db.ts (export default defineData({ ... })) with app/db/migrations/.snapshot.json and
writes the next migration, with a down part, for you to read before whippet db migrate.`,
} as const;

/**
 * A command with a usage in {@link COMMAND_USAGE}.
 *
 * @example
 * ```ts
 * const command: UsageCommand = "db";
 * ```
 */
export type UsageCommand = keyof typeof COMMAND_USAGE;

/**
 * Whether `command` has a usage in {@link COMMAND_USAGE}.
 *
 * @example
 * ```ts
 * hasUsage("db"); // true
 * hasUsage("bench"); // false: it prints its own help
 * ```
 */
export function hasUsage(command: string): command is UsageCommand {
  return Object.hasOwn(COMMAND_USAGE, command);
}

/**
 * Whether `args` ask for help: `--help` or `-h` before a `--`.
 *
 * @example
 * ```ts
 * asksForHelp(["--root", "site", "--help"]); // true
 * ```
 */
export function asksForHelp(args: readonly string[]): boolean {
  const end = args.indexOf("--");
  const options = end < 0 ? args : args.slice(0, end);
  return options.includes("--help") || options.includes("-h");
}
