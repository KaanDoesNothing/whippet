/**
 * Migrations (decision 0457): files in one directory, applied in name order, each once, each in its own
 * transaction, recorded in `_whippet_migrations` with a checksum so an edited migration is reported.
 */
import type { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The conventional migrations folder, relative to the project root; `whippet build` copies it (decision 0483).
 *
 * @example
 * ```ts
 * join(root, MIGRATIONS_DIR); // "/repo/app/db/migrations"
 * ```
 */
export const MIGRATIONS_DIR = "app/db/migrations";

/** `0001-create-users.sql` or `0002-backfill.ts`: four digits, a dash, a kebab-case name. */
const NAME = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.(sql|ts)$/;

/**
 * One migration file.
 *
 * @example
 * ```ts
 * const file: MigrationFile = { id: "0001-create-users", path: "app/db/migrations/0001-create-users.sql", kind: "sql" };
 * ```
 */
export interface MigrationFile {
  readonly id: string;
  readonly path: string;
  readonly kind: "sql" | "ts";
}

/**
 * A migration's state, as `whippet db status` prints it.
 *
 * @example
 * ```ts
 * const row: MigrationStatus = { id: "0001-create-users", state: "applied", appliedAt: "2026-12-30 10:00:00" };
 * ```
 */
export interface MigrationStatus {
  readonly id: string;
  /** `changed`: applied, but the file differs from what was applied. `missing`: applied, but the file is gone. */
  readonly state: "applied" | "pending" | "changed" | "missing";
  readonly appliedAt: string | null;
}

/**
 * What a TypeScript migration exports: `up`, which receives the open database inside the migration's
 * transaction.
 *
 * @example
 * ```ts
 * // app/db/migrations/0003-split-names.ts
 * export function up(db: Database) {
 *   for (const row of db.query("SELECT id, name FROM users").all()) { ... }
 * }
 * ```
 */
export interface MigrationModule {
  readonly up: (db: Database) => void;
  /** Undoes `up`, for `whippet db rollback` (decision 0554). */
  readonly down?: (db: Database) => void;
}

/**
 * The line that ends a SQL migration's up part and starts its down part, which `whippet db rollback` runs
 * (decision 0554). A file without it cannot be rolled back.
 *
 * @example
 * ```ts
 * splitMigration(`CREATE TABLE t (id INTEGER);\n${DOWN_MARKER}\nDROP TABLE t;`).down; // "DROP TABLE t;"
 * ```
 */
export const DOWN_MARKER = "-- whippet:down";

/**
 * The line that marks a SQLite migration which rebuilds tables: the runner turns foreign key enforcement off around
 * it, so dropping the old table cascades nothing, and checks every foreign key before it commits (decision 0554).
 *
 * @example
 * ```ts
 * const generated = `${REBUILD_MARKER}\nCREATE TABLE "_whippet_new_users" (...);`;
 * ```
 */
export const REBUILD_MARKER = "-- whippet:rebuild";

/**
 * A SQL migration's up and down parts. `down` is `null` without a {@link DOWN_MARKER} line.
 *
 * @example
 * ```ts
 * splitMigration("CREATE TABLE t (id INTEGER);"); // { up: "CREATE TABLE t (id INTEGER);", down: null }
 * ```
 */
export function splitMigration(text: string): { readonly up: string; readonly down: string | null } {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((line) => line.trim() === DOWN_MARKER);
  if (at === -1) return { up: text, down: null };
  return { up: lines.slice(0, at).join("\n"), down: lines.slice(at + 1).join("\n") };
}

/** Whether SQL holds a statement, not only comments and blank lines; SQLite refuses an empty one. */
const hasStatements = (text: string) => text.replace(/--[^\n]*/g, "").trim() !== "";

/** The `up` or `down` export of a TypeScript migration, or `null`. */
function exported(file: MigrationFile, name: "up" | "down"): ((db: Database) => void) | null {
  const module: unknown = import.meta.require(file.path);
  const fn: unknown = typeof module === "object" && module !== null ? Reflect.get(module, name) : undefined;
  // A function exported under the contract's name; MigrationModule describes its signature.
  return typeof fn === "function" ? (fn as (db: Database) => void) : null;
}

/**
 * Runs one step of a migration in a transaction with `record` (which writes or removes its row). A step that
 * rebuilds tables runs with foreign keys off and is checked before it commits.
 */
function runStep(db: Database, step: (db: Database) => void, record: () => void, rebuild: boolean): void {
  const enforced = rebuild && foreignKeysOn(db);
  if (enforced) db.run("PRAGMA foreign_keys = OFF");
  try {
    db.transaction(() => {
      step(db);
      if (rebuild && db.query("PRAGMA foreign_key_check").all().length > 0) {
        throw new Error("rows would point at rows that do not exist (PRAGMA foreign_key_check)");
      }
      record();
    })();
  } finally {
    if (enforced) db.run("PRAGMA foreign_keys = ON");
  }
}

function foreignKeysOn(db: Database): boolean {
  // `PRAGMA foreign_keys` answers one row with one number column.
  const row = db.query("PRAGMA foreign_keys").get() as { foreign_keys: number } | null;
  return row?.foreign_keys === 1;
}

const TABLE = "_whippet_migrations";

/**
 * The migration files of `dir`, in order. Throws for a file that does not follow the naming rule, or two files
 * with one number, because the order would be a guess.
 *
 * @example
 * ```ts
 * listMigrations("app/db/migrations").map((file) => file.id); // ["0001-create-users", "0002-add-notes"]
 * ```
 */
export function listMigrations(dir: string): MigrationFile[] {
  if (!existsSync(dir)) return [];
  const files: MigrationFile[] = [];
  const numbers = new Map<string, string>();
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".") || name.endsWith(".d.ts")) continue;
    const match = NAME.exec(name);
    if (match === null) {
      throw new Error(
        `whippet: db.migrations: ${name} is not a migration name. Name it like 0001-create-users.sql or ` +
          `0002-backfill.ts (whippet db new <name> does this).`,
      );
    }
    const [, number = "", kind] = match;
    const other = numbers.get(number);
    if (other !== undefined) {
      throw new Error(`whippet: db.migrations: ${other} and ${name} share the number ${number}. Renumber one.`);
    }
    numbers.set(number, name);
    files.push({ id: name.replace(/\.(sql|ts)$/, ""), path: join(dir, name), kind: kind === "ts" ? "ts" : "sql" });
  }
  return files;
}

/**
 * The SHA-256 of a migration file, recorded when it is applied so a later edit shows as `changed`.
 *
 * @example
 * ```ts
 * checksum(listMigrations(dir)[0]!); // "9f86d0..."
 * ```
 */
export function checksum(file: MigrationFile): string {
  return new Bun.CryptoHasher("sha256").update(readFileSync(file.path)).digest("hex");
}

function ensureTable(db: Database): void {
  db.run(
    `CREATE TABLE IF NOT EXISTS ${TABLE} (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, ` +
      `applied_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  );
}

/**
 * One row of `_whippet_migrations`.
 *
 * @example
 * ```ts
 * const row: Applied = { id: "0001-create-users", checksum: "9f86d0...", applied_at: "2026-12-30 10:00:00" };
 * ```
 */
export interface Applied {
  readonly id: string;
  readonly checksum: string;
  readonly applied_at: string;
}

function applied(db: Database): Map<string, Applied> {
  ensureTable(db);
  // The table is ours and has exactly these columns.
  const rows = db.query(`SELECT id, checksum, applied_at FROM ${TABLE} ORDER BY id`).all() as Applied[];
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Every migration's state, files first, then applied migrations whose file is gone.
 *
 * @example
 * ```ts
 * migrationStatus(db, "app/db/migrations").filter((row) => row.state === "pending");
 * ```
 */
export function migrationStatus(db: Database, dir: string): MigrationStatus[] {
  return statusOf(listMigrations(dir), applied(db));
}

/**
 * Every migration's state from the files and the applied rows, for any database.
 *
 * @example
 * ```ts
 * statusOf(listMigrations(dir), new Map()); // every file pending
 * ```
 */
export function statusOf(files: readonly MigrationFile[], done: ReadonlyMap<string, Applied>): MigrationStatus[] {
  const rows: MigrationStatus[] = files.map((file) => {
    const row = done.get(file.id);
    if (row === undefined) return { id: file.id, state: "pending", appliedAt: null };
    return { id: file.id, state: row.checksum === checksum(file) ? "applied" : "changed", appliedAt: row.applied_at };
  });
  const known = new Set(files.map((file) => file.id));
  for (const row of done.values()) {
    if (!known.has(row.id)) rows.push({ id: row.id, state: "missing", appliedAt: row.applied_at });
  }
  return rows;
}

/**
 * Applies every pending migration in order, each in a transaction with its record, and returns their ids. A
 * failing migration is rolled back and stops the run with its name in the error; the ones before it stay applied.
 *
 * @example
 * ```ts
 * migrate(db, "app/db/migrations"); // ["0002-add-notes"]
 * ```
 */
export function migrate(db: Database, dir: string): string[] {
  const done = applied(db);
  const ran: string[] = [];
  for (const file of listMigrations(dir)) {
    if (done.has(file.id)) continue;
    // Bun's `require` loads TypeScript synchronously, so migrating (and the first query that does it) stays sync.
    let up: (db: Database) => void;
    let rebuild = false;
    if (file.kind === "ts") {
      const fn = exported(file, "up");
      if (fn === null) throw new Error(`whippet: db migrate: ${file.id}.ts must export function up(db).`);
      up = fn;
    } else {
      const text = readFileSync(file.path, "utf8");
      const sql = splitMigration(text).up;
      rebuild = text.includes(REBUILD_MARKER);
      // A new file holds only a comment, which SQLite refuses as an empty statement; it is applied as a no-op.
      up = (target) => {
        if (hasStatements(sql)) target.run(sql);
      };
    }
    try {
      runStep(
        db,
        up,
        () => db.query(`INSERT INTO ${TABLE} (id, checksum) VALUES (?, ?)`).run(file.id, checksum(file)),
        rebuild,
      );
    } catch (error) {
      throw new Error(`whippet: db migrate: ${file.id} failed and was rolled back: ${String(error)}`, { cause: error });
    }
    ran.push(file.id);
  }
  return ran;
}

/**
 * Undoes the last `steps` applied migrations, newest first, each in a transaction: a SQL file's part after
 * {@link DOWN_MARKER}, or a TypeScript file's `down` export. Returns their ids. Throws, before undoing anything, when
 * one of them cannot be undone.
 *
 * @example
 * ```ts
 * rollback(db, "app/db/migrations", 1); // ["0003-add-bio"]
 * ```
 */
export function rollback(db: Database, dir: string, steps = 1): string[] {
  if (!Number.isInteger(steps) || steps < 1)
    throw new Error("whippet: db rollback: steps is a whole number of 1 or more.");
  const files = new Map(listMigrations(dir).map((file) => [file.id, file]));
  const last = [...applied(db).keys()].sort().reverse().slice(0, steps);
  const plan = last.map((id) => {
    const file = files.get(id);
    if (file === undefined) throw new Error(`whippet: db rollback: ${id} was applied but its file is gone.`);
    if (file.kind === "ts") {
      const down = exported(file, "down");
      if (down === null) throw new Error(`whippet: db rollback: ${id}.ts has no down(db) export to undo it.`);
      return { file, down, rebuild: false };
    }
    const text = readFileSync(file.path, "utf8");
    const down = splitMigration(text).down;
    if (down === null) throw new Error(`whippet: db rollback: ${id}.sql has no "${DOWN_MARKER}" section to undo it.`);
    return {
      file,
      down: (target: Database) => {
        if (hasStatements(down)) target.run(down);
      },
      rebuild: text.includes(REBUILD_MARKER),
    };
  });
  for (const step of plan) {
    try {
      runStep(db, step.down, () => db.query(`DELETE FROM ${TABLE} WHERE id = ?`).run(step.file.id), step.rebuild);
    } catch (error) {
      throw new Error(`whippet: db rollback: ${step.file.id} failed and was rolled back: ${String(error)}`, {
        cause: error,
      });
    }
  }
  return plan.map((step) => step.file.id);
}

/**
 * Drops every table, the migrations record included, then applies every migration. For development and tests.
 *
 * @example
 * ```ts
 * fresh(db, "app/db/migrations"); // ["0001-create-users", "0002-add-notes"]
 * ```
 */
export function fresh(db: Database, dir: string): string[] {
  const enforced = foreignKeysOn(db);
  if (enforced) db.run("PRAGMA foreign_keys = OFF");
  try {
    // Names come from SQLite's own catalog; quotes double any quote inside.
    const tables = db
      .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[];
    db.transaction(() => {
      for (const { name } of tables) db.run(`DROP TABLE "${name.replaceAll('"', '""')}"`);
    })();
  } finally {
    if (enforced) db.run("PRAGMA foreign_keys = ON");
  }
  return migrate(db, dir);
}

/**
 * Creates the next migration file, `NNNN-<name>.sql` (or `.ts`), and returns its path.
 *
 * @example
 * ```ts
 * newMigration("app/db/migrations", "add notes"); // "app/db/migrations/0003-add-notes.sql"
 * ```
 */
export function newMigration(dir: string, name: string, kind: "sql" | "ts" = "sql"): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug === "") throw new Error("whippet db new: give the migration a name, such as add-notes.");
  const last = listMigrations(dir).at(-1);
  const next = (last === undefined ? 1 : Number(last.id.slice(0, 4)) + 1).toString().padStart(4, "0");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${next}-${slug}.${kind}`);
  const body =
    kind === "sql"
      ? `-- ${slug}: runs once, in a transaction, by whippet db migrate.\n`
      : `import type { Database } from "bun:sqlite";\n\n// Runs once, in a transaction, by whippet db migrate.\nexport function up(db: Database): void {}\n`;
  writeFileSync(path, body, { flag: "wx" });
  return path;
}
