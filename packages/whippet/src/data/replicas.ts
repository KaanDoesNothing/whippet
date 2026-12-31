/**
 * Read replicas (decision 0753): a driver that sends reads to replicas in turn and everything else to the primary.
 *
 * - **Reads** are statements that start with `SELECT` or `WITH` and cannot change anything: no `FOR UPDATE`/`FOR
 *   SHARE`, no `INTO`, no data-changing `WITH`, no advisory locks, sequences or `set_config`. Anything else is a write.
 * - **Writes, transactions and migrations** go to the primary. After the first of them in a request, that request's
 *   reads go to the primary too (read-your-writes, decision 0754).
 * - **Health.** A replica that cannot be reached is skipped, with checks from 1 s doubling to 30 s until it answers.
 *   With `replicaLag`, a replica found further behind than that is skipped until it catches up (checked every 5 s).
 *   A read that fails because the replica is down, or because a hot standby cancelled it, runs again on the primary.
 */
import { logger } from "../log/index";
import type { Driver, RawRow } from "./driver";
import { currentDataScope } from "./scope";

/** Words that make a `SELECT` or `WITH` more than a read. */
const NOT_READ =
  /\bfor\s+(?:update|share|no\s+key\s+update|key\s+share)\b|\binto\b|\b(?:insert|update|delete|merge|truncate|copy|lock)\b|\b(?:nextval|setval|pg_advisory\w*|pg_try_advisory\w*|set_config|pg_notify|lo_\w+|txid_current|pg_current_xact_id)\s*\(/i;

/**
 * Whether a statement only reads, so a replica may run it.
 *
 * @example
 * ```ts
 * isRead('SELECT * FROM "users"'); // true
 * isRead('SELECT * FROM "users" FOR UPDATE'); // false
 * ```
 */
export function isRead(text: string): boolean {
  const clean = text.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, " ").trim();
  if (!/^(?:select|with)\b/i.test(clean)) return false;
  // Literals and quoted names are left out, so a column called "update" stays a read.
  const bare = clean.replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, '""');
  // A second statement after a semicolon could be anything.
  return !/;\s*\S/.test(bare) && !NOT_READ.test(bare);
}

/** Errors after which the replica is taken out until it answers again. */
const DOWN_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH"]);
/** Server states that mean the server is going away or full: 57P01 to 57P03, 53300. */
const DOWN_STATES = new Set(["57P01", "57P02", "57P03", "53300"]);
/** A read-only server refusing a statement (25006), or a standby cancelling a read for replay (40001). */
const RETRY_STATES = new Set(["25006", "40001"]);

const field = (error: unknown, name: string): string =>
  typeof error === "object" && error !== null ? String(Reflect.get(error, name) ?? "") : "";

/**
 * Whether an error means the server could not be reached or is going away.
 *
 * @example
 * ```ts
 * unreachable({ code: "ERR_POSTGRES_CONNECTION_REFUSED" }); // true
 * ```
 */
export function unreachable(error: unknown): boolean {
  const code = field(error, "code");
  return code.startsWith("ERR_POSTGRES_CONNECTION") || DOWN_CODES.has(code) || DOWN_STATES.has(field(error, "errno"));
}

/** Whether a read that failed on a replica should run again on the primary. */
function retryable(error: unknown): boolean {
  return unreachable(error) || RETRY_STATES.has(field(error, "errno"));
}

/** How far behind a replica is, in seconds: 0 when it has replayed all it received, or when it is not a standby. */
export const LAG_SQL =
  "SELECT CASE WHEN NOT pg_is_in_recovery() OR pg_last_wal_receive_lsn() = pg_last_wal_replay_lsn() THEN 0 " +
  "ELSE COALESCE(EXTRACT(EPOCH FROM now() - pg_last_xact_replay_timestamp()), 0) END AS lag";

const FIRST_RETRY = 1000;
const LAST_RETRY = 30_000;
/** How often the lag of a replica in use is measured, with `replicaLag`. */
export const LAG_CHECK_EVERY = 5000;

/**
 * Options of {@link replicatedDriver}.
 *
 * @example
 * ```ts
 * const options: ReplicatedOptions = { maxLag: 2, names: ["replica 1"] };
 * ```
 */
export interface ReplicatedOptions {
  /** Seconds a replica may trail the primary; `null` does not measure it. */
  readonly maxLag: number | null;
  /** Names of the replicas for log lines: `replica 1 (db-2.internal)`. */
  readonly names: readonly string[];
  /** The clock, for tests. */
  readonly now?: () => number;
}

interface Replica {
  readonly driver: Driver;
  readonly name: string;
  /** Whether the last contact worked. */
  up: boolean;
  failures: number;
  /** When a replica that is down is checked again, or when the lag is measured next. */
  checkAt: number;
  lag: number | null;
  checking: Promise<void> | null;
}

/**
 * A driver that sends reads to `replicas` round-robin and everything else to `primary`.
 *
 * @example
 * ```ts
 * const driver = replicatedDriver(postgresDriver(primaryUrl), [postgresDriver(replicaUrl)], { maxLag: null, names: ["replica 1"] });
 * ```
 */
export function replicatedDriver(primary: Driver, replicas: readonly Driver[], options: ReplicatedOptions): Driver {
  const now = options.now ?? Date.now;
  const nodes: Replica[] = replicas.map((driver, index) => ({
    driver,
    name: options.names[index] ?? `replica ${String(index + 1)}`,
    up: true,
    failures: 0,
    checkAt: 0,
    lag: null,
    checking: null,
  }));
  let turn = 0;

  const down = (node: Replica, error: unknown): void => {
    if (node.up) {
      logger().warn(
        `whippet: data: ${node.name} cannot be reached; its reads go to the other replicas or the primary until it answers.`,
        { error: error instanceof Error ? error.message : String(error) },
      );
    }
    node.up = false;
    node.failures += 1;
    node.checkAt = now() + Math.min(LAST_RETRY, FIRST_RETRY * 2 ** (node.failures - 1));
  };

  const check = (node: Replica): void => {
    if (node.checking !== null) return;
    node.checking = (async () => {
      try {
        const [row] = await node.driver.all(options.maxLag === null ? "SELECT 1 AS up" : LAG_SQL, []);
        if (!node.up) logger().info(`whippet: data: ${node.name} answers again.`);
        node.up = true;
        node.failures = 0;
        node.lag = options.maxLag === null ? null : Number(row?.lag ?? 0);
        node.checkAt = now() + LAG_CHECK_EVERY;
      } catch (error) {
        down(node, error);
      } finally {
        node.checking = null;
      }
    })();
  };

  /** The next replica to read from, or `null` for the primary. Checks that are due start without waiting. */
  const pick = (): Replica | null => {
    for (let tried = 0; tried < nodes.length; tried++) {
      const node = nodes[(turn + tried) % nodes.length];
      if (node === undefined) continue;
      const due = now() >= node.checkAt;
      if (!node.up) {
        if (due) check(node);
        continue;
      }
      if (options.maxLag !== null && due) check(node);
      if (options.maxLag !== null && node.lag !== null && node.lag > options.maxLag) continue;
      turn = (turn + tried + 1) % nodes.length;
      return node;
    }
    return null;
  };

  const self: Driver = {
    dialect: primary.dialect,
    async all(text: string, params: readonly unknown[], signal?: AbortSignal): Promise<RawRow[]> {
      const scope = currentDataScope();
      if (!isRead(text)) {
        scope?.wrote.add(self);
        return primary.all(text, params, signal);
      }
      const node = scope?.wrote.has(self) === true ? null : pick();
      if (node === null) return primary.all(text, params, signal);
      try {
        return await node.driver.all(text, params, signal);
      } catch (error) {
        // A query stopped by its signal is not tried again on the primary (decision 0825).
        if (signal?.aborted === true || !retryable(error)) throw error;
        if (unreachable(error)) down(node, error);
        return primary.all(text, params, signal);
      }
    },
    async exec(text) {
      currentDataScope()?.wrote.add(self);
      await primary.exec(text);
    },
    transaction(fn) {
      currentDataScope()?.wrote.add(self);
      return primary.transaction(fn);
    },
    async close() {
      await Promise.all([primary.close(), ...nodes.map(async (node) => node.driver.close())]);
    },
  };
  return self;
}
