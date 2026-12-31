/**
 * The SQLite backend (decision 0572): one `whippet_jobs` table in a `bun:sqlite` database, the default in
 * production. Jobs survive restarts, and several workers, in one process or several on the same machine, share the
 * queue: `reserve` runs in a `BEGIN IMMEDIATE` transaction, so two workers never lease the same job.
 */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { LEASE_EXPIRED, type JobCounts, type JobRecord, type JobState, type QueueBackend } from "./backend";

/**
 * Options of {@link sqliteBackend}.
 *
 * @example
 * ```ts
 * const options: SqliteBackendOptions = { path: "data/whippet.sqlite" };
 * ```
 */
export interface SqliteBackendOptions {
  /** The database file (created when missing), `":memory:"`, or an open `Database`. */
  readonly path: string | Database;
}

interface Row {
  id: string;
  name: string;
  queue: string;
  payload: string;
  priority: number;
  attempts: number;
  max_attempts: number;
  run_at: number;
  state: JobState;
  locked_until: number | null;
  locked_by: string | null;
  key: string | null;
  error: string | null;
  created_at: number;
  failed_at: number | null;
  trace: string | null;
}

const SCHEMA = `CREATE TABLE IF NOT EXISTS whippet_jobs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  queue TEXT NOT NULL,
  payload TEXT NOT NULL,
  priority INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  max_attempts INTEGER NOT NULL,
  run_at INTEGER NOT NULL,
  state TEXT NOT NULL,
  locked_until INTEGER,
  locked_by TEXT,
  key TEXT UNIQUE,
  error TEXT,
  created_at INTEGER NOT NULL,
  failed_at INTEGER,
  trace TEXT
)`;
const INDEX = "CREATE INDEX IF NOT EXISTS whippet_jobs_due ON whippet_jobs (state, queue, priority DESC, run_at)";

function record(row: Row): JobRecord {
  return {
    id: row.id,
    name: row.name,
    queue: row.queue,
    payload: JSON.parse(row.payload),
    priority: row.priority,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    runAt: row.run_at,
    state: row.state,
    lockedUntil: row.locked_until,
    lockedBy: row.locked_by,
    key: row.key,
    error: row.error,
    ...(row.trace === null ? {} : { trace: row.trace }),
    createdAt: row.created_at,
    failedAt: row.failed_at,
  };
}

/** `?, ?, ?` for a list of queues. */
const marks = (count: number): string => Array.from({ length: count }, () => "?").join(", ");

/**
 * A backend that keeps jobs in SQLite. Open it on a file every worker process can reach (one machine).
 *
 * @example
 * ```ts
 * import { sqliteBackend } from "whippet-lang/jobs";
 * const backend = sqliteBackend({ path: "data/whippet.sqlite" });
 * ```
 */
export function sqliteBackend(options: SqliteBackendOptions): QueueBackend {
  const own = typeof options.path === "string";
  const open = (path: string): Database => {
    if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
    const db = new Database(path, { create: true });
    // WAL lets workers read while one writes; the busy timeout makes a second writer wait instead of failing.
    db.run("PRAGMA journal_mode = WAL");
    db.run("PRAGMA busy_timeout = 5000");
    return db;
  };
  const db = typeof options.path === "string" ? open(options.path) : options.path;
  db.run(SCHEMA);
  // Tables made before jobs carried their trace context get the column (decision 0728).
  const columns = db.query<{ name: string }, []>("PRAGMA table_info(whippet_jobs)").all();
  if (!columns.some((column) => column.name === "trace")) db.run("ALTER TABLE whippet_jobs ADD COLUMN trace TEXT");
  db.run(INDEX);
  const byKey = db.query<{ id: string }, [string]>("SELECT id FROM whippet_jobs WHERE key = ?");
  const insert = db.query<
    null,
    [string, string, string, string, number, number, number, string | null, number, string | null]
  >(
    "INSERT INTO whippet_jobs (id, name, queue, payload, priority, attempts, max_attempts, run_at, state, key, created_at, trace) " +
      "VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'waiting', ?, ?, ?)",
  );
  const expire = db.query<null, [number, string, number]>(
    "UPDATE whippet_jobs SET state = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'waiting' END, " +
      "failed_at = CASE WHEN attempts >= max_attempts THEN ? ELSE NULL END, error = ?, locked_by = NULL, " +
      "locked_until = NULL WHERE state = 'running' AND locked_until <= ?",
  );
  const lease = db.query<null, [number, string, string]>(
    "UPDATE whippet_jobs SET state = 'running', attempts = attempts + 1, locked_until = ?, locked_by = ? WHERE id = ?",
  );
  const get = db.query<Row, [string]>("SELECT * FROM whippet_jobs WHERE id = ?");
  const remove = db.query<null, [string, string]>(
    "DELETE FROM whippet_jobs WHERE id = ? AND state = 'running' AND locked_by = ?",
  );
  const release = db.query<null, [number, string, string, string]>(
    "UPDATE whippet_jobs SET state = 'waiting', run_at = ?, error = ?, locked_by = NULL, locked_until = NULL " +
      "WHERE id = ? AND state = 'running' AND locked_by = ?",
  );
  const fail = db.query<null, [string, number, string, string]>(
    "UPDATE whippet_jobs SET state = 'failed', error = ?, failed_at = ?, locked_by = NULL, locked_until = NULL " +
      "WHERE id = ? AND state = 'running' AND locked_by = ?",
  );
  const counts = db.query<{ state: JobState; count: number }, []>(
    "SELECT state, COUNT(*) AS count FROM whippet_jobs GROUP BY state",
  );

  const reserve = db.transaction(
    (queues: readonly string[], now: number, leaseMs: number, worker: string): JobRecord | null => {
      expire.run(now, LEASE_EXPIRED, now);
      const next = db
        .query<Row, (string | number)[]>(
          `SELECT * FROM whippet_jobs WHERE state = 'waiting' AND run_at <= ? AND queue IN (${marks(queues.length)}) ` +
            "ORDER BY priority DESC, run_at, created_at LIMIT 1",
        )
        .get(now, ...queues);
      if (next === null) return null;
      lease.run(now + leaseMs, worker, next.id);
      const leased = get.get(next.id);
      return leased === null ? null : record(leased);
    },
  );
  const add = db.transaction((job: Parameters<QueueBackend["add"]>[0], now: number) => {
    if (job.key !== null) {
      const existing = byKey.get(job.key);
      if (existing !== null) return { id: existing.id, created: false };
    }
    const id = crypto.randomUUID();
    insert.run(
      id,
      job.name,
      job.queue,
      JSON.stringify(job.payload),
      job.priority,
      job.maxAttempts,
      job.runAt,
      job.key,
      now,
      job.trace ?? null,
    );
    return { id, created: true };
  });
  const failedWhere = (id: string | null): [string, string[]] =>
    id === null ? ["state = 'failed'", []] : ["state = 'failed' AND id = ?", [id]];

  return {
    name: "sqlite",
    add: (job, now) => Promise.resolve(add.immediate(job, now)),
    // IMMEDIATE takes the write lock before reading, so a second worker waits and then sees the lease.
    reserve: (queues, now, leaseMs, worker) =>
      Promise.resolve(queues.length === 0 ? null : reserve.immediate(queues, now, leaseMs, worker)),
    complete(id, worker) {
      remove.run(id, worker);
      return Promise.resolve();
    },
    release(id, worker, runAt, error) {
      release.run(runAt, error, id, worker);
      return Promise.resolve();
    },
    fail(id, worker, error, now) {
      fail.run(error, now, id, worker);
      return Promise.resolve();
    },
    list(state, limit) {
      const order = state === "failed" ? "failed_at DESC" : "priority DESC, run_at, created_at";
      const rows = db
        .query<Row, [string, number]>(`SELECT * FROM whippet_jobs WHERE state = ? ORDER BY ${order} LIMIT ?`)
        .all(state, limit);
      return Promise.resolve(rows.map(record));
    },
    counts() {
      const out: Record<JobState, number> = { waiting: 0, running: 0, failed: 0 };
      for (const row of counts.all()) out[row.state] = row.count;
      return Promise.resolve<JobCounts>(out);
    },
    nextRunAt(queues) {
      if (queues.length === 0) return Promise.resolve(null);
      const row = db
        .query<{ next: number | null }, string[]>(
          `SELECT MIN(run_at) AS next FROM whippet_jobs WHERE state = 'waiting' AND queue IN (${marks(queues.length)})`,
        )
        .get(...queues);
      return Promise.resolve(row?.next ?? null);
    },
    retryFailed(id, now) {
      const [where, params] = failedWhere(id);
      const result = db
        .query<null, (string | number)[]>(
          `UPDATE whippet_jobs SET state = 'waiting', attempts = 0, run_at = ?, failed_at = NULL WHERE ${where}`,
        )
        .run(now, ...params);
      return Promise.resolve(result.changes);
    },
    flushFailed(id) {
      const [where, params] = failedWhere(id);
      return Promise.resolve(
        db.query<null, string[]>(`DELETE FROM whippet_jobs WHERE ${where}`).run(...params).changes,
      );
    },
    close() {
      if (own) db.close();
      return Promise.resolve();
    },
  };
}
