/**
 * Migrations on Postgres (decision 0554): the same files, names, checksums and `_whippet_migrations` table as the
 * SQLite runner of `whippet-lang/db`, applied through the data layer's asynchronous driver.
 */
import { readFileSync } from "node:fs";
import {
  checksum,
  DOWN_MARKER,
  listMigrations,
  splitMigration,
  statusOf,
  type Applied,
  type MigrationFile,
  type MigrationStatus,
} from "../db/migrations";
import type { Driver } from "./driver";

/**
 * The migration calls of a data object.
 *
 * @example
 * ```ts
 * await migrator.migrate(); // ["0002-add-bio"]
 * ```
 */
export interface Migrator {
  migrate(): Promise<string[]>;
  rollback(steps: number): Promise<string[]>;
  status(): Promise<MigrationStatus[]>;
  fresh(): Promise<string[]>;
}

const TABLE = "_whippet_migrations";

/** A step of a migration: SQL text, or a TypeScript export that gets the driver. */
type Step = (driver: Driver) => Promise<void>;

/** The `up` or `down` of a TypeScript migration; on Postgres it receives the data layer's driver. */
async function exported(file: MigrationFile, name: "up" | "down"): Promise<Step | null> {
  const module: unknown = await import(file.path);
  const fn: unknown = typeof module === "object" && module !== null ? Reflect.get(module, name) : undefined;
  if (typeof fn !== "function") return null;
  return async (driver) => {
    // A migration's export is the author's function; it may return a promise.
    await (fn as (driver: Driver) => unknown)(driver);
  };
}

const sqlStep =
  (text: string): Step =>
  async (driver) => {
    if (text.replace(/--[^\n]*/g, "").trim() !== "") await driver.exec(text);
  };

/**
 * The migrator for a Postgres driver and a migrations folder.
 *
 * @example
 * ```ts
 * await postgresMigrator(driver, "app/db/migrations").status();
 * ```
 */
export function postgresMigrator(driver: Driver, dir: string): Migrator {
  const done = async (): Promise<Map<string, Applied>> => {
    await driver.exec(
      `CREATE TABLE IF NOT EXISTS ${TABLE} (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)`,
    );
    const rows = await driver.all(`SELECT id, checksum, applied_at FROM ${TABLE} ORDER BY id`, []);
    // The table is ours and has exactly these text columns.
    return new Map((rows as unknown as Applied[]).map((row) => [row.id, row]));
  };
  const migrate = async (): Promise<string[]> => {
    const applied = await done();
    const ran: string[] = [];
    for (const file of listMigrations(dir)) {
      if (applied.has(file.id)) continue;
      const step =
        file.kind === "ts" ? await exported(file, "up") : sqlStep(splitMigration(readFileSync(file.path, "utf8")).up);
      if (step === null) throw new Error(`whippet: db migrate: ${file.id}.ts must export function up(db).`);
      try {
        await driver.transaction(async (tx) => {
          await step(tx);
          const at = new Date().toISOString().replace("T", " ").slice(0, 19);
          await tx.all(`INSERT INTO ${TABLE} (id, checksum, applied_at) VALUES ($1, $2, $3)`, [
            file.id,
            checksum(file),
            at,
          ]);
        });
      } catch (error) {
        throw new Error(`whippet: db migrate: ${file.id} failed and was rolled back: ${String(error)}`, {
          cause: error,
        });
      }
      ran.push(file.id);
    }
    return ran;
  };
  return {
    migrate,
    async rollback(steps) {
      if (!Number.isInteger(steps) || steps < 1) {
        throw new Error("whippet: db rollback: steps is a whole number of 1 or more.");
      }
      const files = new Map(listMigrations(dir).map((file) => [file.id, file]));
      const last = [...(await done()).keys()].sort().reverse().slice(0, steps);
      const plan: { id: string; step: Step }[] = [];
      for (const id of last) {
        const file = files.get(id);
        if (file === undefined) throw new Error(`whippet: db rollback: ${id} was applied but its file is gone.`);
        const down =
          file.kind === "ts" ? await exported(file, "down") : splitMigration(readFileSync(file.path, "utf8")).down;
        if (down === null) {
          throw new Error(`whippet: db rollback: ${id} has no "${DOWN_MARKER}" section or down export to undo it.`);
        }
        plan.push({ id, step: typeof down === "string" ? sqlStep(down) : down });
      }
      for (const { id, step } of plan) {
        try {
          await driver.transaction(async (tx) => {
            await step(tx);
            await tx.all(`DELETE FROM ${TABLE} WHERE id = $1`, [id]);
          });
        } catch (error) {
          throw new Error(`whippet: db rollback: ${id} failed and was rolled back: ${String(error)}`, { cause: error });
        }
      }
      return plan.map((entry) => entry.id);
    },
    status: async () => statusOf(listMigrations(dir), await done()),
    async fresh() {
      const tables = await driver.all("SELECT tablename FROM pg_tables WHERE schemaname = current_schema()", []);
      await driver.transaction(async (tx) => {
        for (const row of tables) {
          const name = String(row.tablename).replaceAll('"', '""');
          await tx.exec(`DROP TABLE IF EXISTS "${name}" CASCADE`);
        }
      });
      return migrate();
    },
  };
}
