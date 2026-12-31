/**
 * `whippet db migrate | rollback | status | fresh | seed | new <name>` (decisions 0457 and 0554). The database is the
 * default export of `app/db.ts` (or `app/db/index.ts`): a `defineDatabase` SQLite database, or a `defineData` object
 * (SQLite or Postgres). Loading it opens nothing.
 */
import { existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { AppDatabase, MigrationStatus } from "../db/index";
import { newMigration } from "../db/migrations";
import { isData, type Data, type ModelMap } from "../data/data";

/** Where the command writes, as `CliIo` in cli.ts. */
interface Io {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export const DB_USAGE = `Usage: whippet db <command> [--root <dir>]

Commands:
  migrate          Apply pending migrations from app/db/migrations
  rollback         Undo the last migration with its down part (--steps <n> for more)
  status           List migrations and whether each is applied
  fresh            Drop every table and migrate again (refused in production without --force)
  seed             Run app/db/seed.ts (needs app/db.ts to export defineData)
  new <name>       Create the next migration file (--ts for a TypeScript one)`;

const COMMANDS = ["migrate", "rollback", "status", "fresh", "seed", "new"];

/** What every command needs, from either kind of export. */
interface Target {
  migrate(): Promise<string[]>;
  rollback(steps: number): Promise<string[]>;
  status(): Promise<MigrationStatus[]>;
  fresh(): Promise<string[]>;
  close(): Promise<void>;
  readonly migrations: string;
  readonly data: Data<ModelMap> | null;
}

const isDatabase = (value: unknown): value is AppDatabase =>
  typeof value === "object" && value !== null && "paths" in value && "migrate" in value && "status" in value;

function target(value: AppDatabase | Data<ModelMap>): Target {
  if (isData(value)) {
    return {
      migrate: () => value.migrate(),
      rollback: (steps) => value.rollback(steps),
      status: () => value.status(),
      fresh: () => value.fresh(),
      close: () => value.close(),
      migrations: value.migrations,
      data: value,
    };
  }
  return {
    migrate: () => Promise.resolve(value.migrate()),
    rollback: (steps) => Promise.resolve(value.rollback(steps)),
    status: () => Promise.resolve(value.status()),
    fresh: () => Promise.resolve(value.fresh()),
    close: () => {
      value.close();
      return Promise.resolve();
    },
    migrations: value.paths.migrations,
    data: null,
  };
}

/**
 * The project's database export, or a message saying where it should be.
 *
 * @example
 * ```ts
 * const db = await loadDatabase(process.cwd());
 * ```
 */
export async function loadDatabase(root: string): Promise<AppDatabase | Data<ModelMap> | string> {
  const file = ["app/db.ts", "app/db/index.ts"].map((name) => join(root, name)).find((path) => existsSync(path));
  if (file === undefined) {
    return 'no database: create app/db.ts with export default defineDatabase({ path: "data/app.sqlite" }).';
  }
  const module: unknown = await import(pathToFileURL(file).href);
  const value: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (!isData(value) && !isDatabase(value)) {
    return `${relative(root, file).replaceAll("\\", "/")} must export default defineDatabase({ ... }) or defineData({ ... }).`;
  }
  return value;
}

interface Parsed {
  readonly command: string | undefined;
  readonly rest: string[];
  readonly root: string;
  readonly ts: boolean;
  readonly force: boolean;
  readonly steps: number;
}

function parse(args: readonly string[], cwd: string): Parsed | string {
  const rest: string[] = [];
  let root = cwd;
  let ts = false;
  let force = false;
  let steps = 1;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--root") {
      const dir = args[i + 1];
      if (dir === undefined) return "--root needs a directory.";
      root = resolve(cwd, dir);
      i += 1;
    } else if (arg === "--steps") {
      steps = Number(args[i + 1]);
      if (!Number.isInteger(steps) || steps < 1) return "--steps needs a whole number of 1 or more.";
      i += 1;
    } else if (arg === "--ts") ts = true;
    else if (arg === "--force") force = true;
    else if (arg.startsWith("-")) return `unknown option ${arg}.`;
    else rest.push(arg);
  }
  const command = rest.shift();
  if (force && command !== "fresh") return "--force goes with fresh only.";
  if (args.includes("--steps") && command !== "rollback") return "--steps goes with rollback only.";
  if (ts && command !== "new") return "--ts goes with new only.";
  return { command, rest, root, ts, force, steps };
}

const plural = (count: number, word: string) => `${count.toString()} ${word}${count === 1 ? "" : "s"}`;
const list = (ids: readonly string[]) => ids.map((id) => `  ${id}`).join("\n");

/** The seeder of `app/db/seed.ts`, or a message. */
async function loadSeeder(root: string): Promise<((db: Data<ModelMap>) => unknown) | string> {
  const file = join(root, "app/db/seed.ts");
  if (!existsSync(file))
    return "no seeder: create app/db/seed.ts with export default defineSeeder(async (db) => { ... }).";
  const module: unknown = await import(pathToFileURL(file).href);
  const value: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  if (typeof value !== "function") return "app/db/seed.ts must export default defineSeeder(async (db) => { ... }).";
  // A default-exported function, which defineSeeder types as a Seeder.
  return value as (db: Data<ModelMap>) => unknown;
}

/**
 * Runs `whippet db ...`: 0 when it worked, 1 when migrations are changed or missing or one failed, 2 for a usage
 * error.
 *
 * @example
 * ```ts
 * await runDbCommand(["status"], { cwd: process.cwd(), stdout: console.log, stderr: console.error });
 * ```
 */
export async function runDbCommand(args: readonly string[], io: Io): Promise<number> {
  const parsed = parse(args, io.cwd);
  if (typeof parsed === "string" || parsed.command === undefined) {
    io.stderr(`whippet db: ${typeof parsed === "string" ? parsed : "name a command."}\n\n${DB_USAGE}`);
    return 2;
  }
  const { command, rest, root } = parsed;
  if (!COMMANDS.includes(command)) {
    io.stderr(`whippet db: unknown command "${command}".\n\n${DB_USAGE}`);
    return 2;
  }
  const db = await loadDatabase(root);
  if (typeof db === "string") {
    if (command !== "new") {
      io.stderr(`whippet db: ${db}`);
      return 2;
    }
  }
  const show = (path: string) => relative(io.cwd, path).replaceAll("\\", "/") || ".";
  if (command === "new") {
    const name = rest.join(" ");
    const dir = typeof db === "string" ? join(root, "app/db/migrations") : target(db).migrations;
    try {
      io.stdout(`whippet db: created ${show(newMigration(dir, name, parsed.ts ? "ts" : "sql"))}`);
      return 0;
    } catch (error) {
      io.stderr(`whippet db: ${error instanceof Error ? error.message : String(error)}`);
      return 2;
    }
  }
  // Narrowed above: only `new` continues without a database.
  if (typeof db === "string") return 2;
  const run = target(db);
  try {
    if (command === "migrate") {
      const ran = await run.migrate();
      io.stdout(
        ran.length === 0
          ? "whippet db: nothing to migrate."
          : `whippet db: applied ${plural(ran.length, "migration")}:\n${list(ran)}`,
      );
      return 0;
    }
    if (command === "rollback") {
      const undone = await run.rollback(parsed.steps);
      io.stdout(
        undone.length === 0
          ? "whippet db: nothing to roll back."
          : `whippet db: rolled back ${plural(undone.length, "migration")}:\n${list(undone)}`,
      );
      return 0;
    }
    if (command === "fresh") {
      if (Bun.env.NODE_ENV === "production" && !parsed.force) {
        io.stderr("whippet db: fresh drops every table; NODE_ENV is production, so add --force if you mean it.");
        return 2;
      }
      const ran = await run.fresh();
      io.stdout(`whippet db: dropped every table and applied ${plural(ran.length, "migration")}.`);
      return 0;
    }
    if (command === "seed") {
      if (run.data === null) {
        io.stderr("whippet db: seed needs app/db.ts to export default defineData({ ... }), which has the models.");
        return 2;
      }
      const seeder = await loadSeeder(root);
      if (typeof seeder === "string") {
        io.stderr(`whippet db: ${seeder}`);
        return 2;
      }
      await seeder(run.data);
      io.stdout("whippet db: seeded.");
      return 0;
    }
    const rows = await run.status();
    for (const row of rows) io.stdout(`  ${row.state.padEnd(8)} ${row.id}${row.appliedAt ? `  ${row.appliedAt}` : ""}`);
    const problems = rows.filter((row) => row.state === "changed" || row.state === "missing").length;
    const pending = rows.filter((row) => row.state === "pending").length;
    io.stdout(
      `whippet db: ${rows.length.toString()} migrations, ${pending.toString()} pending` +
        (problems > 0 ? `, ${problems.toString()} changed or missing since they were applied.` : "."),
    );
    return problems > 0 ? 1 : 0;
  } catch (error) {
    io.stderr(`whippet db: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    await run.close();
  }
}
