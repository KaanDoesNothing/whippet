/**
 * `whippet make:migration [name]` (decision 0554): compares the models of `app/db.ts` with the snapshot saved next
 * to the migrations, writes the SQL between them as the next migration, and saves the new snapshot.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { newMigration } from "../db/migrations";
import { migrationText, readSnapshot, snapshotOf, writeSnapshot } from "../data/schema";
import { isData } from "../data/data";
import { loadDatabase } from "./db";

/** Where the command writes, as `CliIo` in cli.ts. */
interface Io {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export const MAKE_MIGRATION_USAGE = `Usage: whippet make:migration [name] [--root <dir>]

Compares the models of app/db.ts (export default defineData({ ... })) with app/db/migrations/.snapshot.json and
writes the next migration, with a down part, for you to read before whippet db migrate.`;

/** A file name from the changes: `create-users-posts` for new tables only, else the first, `add-column-users-bio`. */
function nameFrom(summary: readonly string[]): string {
  const created = summary.filter((line) => line.startsWith("create table ")).map((line) => line.slice(13));
  const only = created.length > 0 && created.length === summary.length;
  return only ? `create ${created.join(" ")}` : (summary[0] ?? "change");
}

/**
 * Runs `whippet make:migration`: 0 when a migration was written or nothing changed, 1 when it failed, 2 for a
 * usage error.
 *
 * @example
 * ```ts
 * await runMakeMigration(["add bio"], { cwd: process.cwd(), stdout: console.log, stderr: console.error });
 * ```
 */
export async function runMakeMigration(args: readonly string[], io: Io): Promise<number> {
  const words: string[] = [];
  let root = io.cwd;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "--root" && args[i + 1] !== undefined) {
      root = resolve(io.cwd, args[i + 1] ?? "");
      i += 1;
    } else if (arg.startsWith("-")) {
      io.stderr(`whippet make:migration: unknown option ${arg}.\n\n${MAKE_MIGRATION_USAGE}`);
      return 2;
    } else words.push(arg);
  }
  const db = await loadDatabase(root);
  if (typeof db === "string" || !isData(db)) {
    io.stderr(
      `whippet make:migration: ${typeof db === "string" ? db : "app/db.ts must export default defineData({ ... }) with the models."}`,
    );
    return 2;
  }
  try {
    const dir = db.migrations;
    const before = readSnapshot(dir, db.dialect);
    const after = snapshotOf(Object.values(db.models), db.dialect);
    const change = migrationText(before, after);
    if (change === null) {
      io.stdout("whippet make:migration: the models match the last migration; nothing to write.");
      return 0;
    }
    mkdirSync(dir, { recursive: true });
    const path = newMigration(dir, words.length > 0 ? words.join(" ") : nameFrom(change.summary));
    writeFileSync(path, change.text);
    writeSnapshot(dir, after);
    io.stdout(
      `whippet make:migration: wrote ${relative(io.cwd, path).replaceAll("\\", "/")}:\n` +
        change.summary.map((line) => `  ${line}`).join("\n") +
        "\nRead it, then run whippet db migrate.",
    );
    return 0;
  } catch (error) {
    io.stderr(`whippet make:migration: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    await db.close();
  }
}
