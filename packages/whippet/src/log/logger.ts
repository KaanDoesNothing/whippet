/**
 * Loggers and channels (decision 0583): a logger writes records to one or more named channels, each with its own
 * minimum level. Fields are redacted before any channel sees them.
 */
import { redact, secretKeys } from "./redact";

/**
 * The levels, least severe first.
 *
 * @example
 * ```ts
 * LOG_LEVELS.indexOf("warn") > LOG_LEVELS.indexOf("info"); // true: warn is more severe
 * ```
 */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

/**
 * How severe a record is.
 *
 * @example
 * ```ts
 * const level: LogLevel = "warn";
 * ```
 */
export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * One log line, as channels receive it: already redacted and JSON-safe.
 *
 * @example
 * ```ts
 * const record: LogRecord = { time: "2026-12-30T10:00:00.000Z", level: "info", message: "signed in", fields: { userId: 7 } };
 * ```
 */
export interface LogRecord {
  /** ISO 8601 time. */
  readonly time: string;
  readonly level: LogLevel;
  readonly message: string;
  /** The request id, set on `ctx.log` and on errors the plugin logs (decision 0584). */
  readonly requestId?: string;
  /** Everything else given with the record or bound with `child()`, redacted. */
  readonly fields: Readonly<Record<string, unknown>>;
}

/**
 * Where records go: the console, a file, or anything with a `write` method.
 *
 * @example
 * ```ts
 * const lines: LogRecord[] = [];
 * const memory: LogChannel = { level: "debug", write: (record) => void lines.push(record) };
 * ```
 */
export interface LogChannel {
  /** Records below this level are skipped. */
  readonly level: LogLevel;
  write(record: LogRecord): void;
  /** Flushes and closes files; called when the app stops. */
  close?(): void | Promise<void>;
}

/**
 * Fields given with a record. `error` may be any thrown value: an `Error` becomes `{ name, message, stack }`.
 *
 * @example
 * ```ts
 * log.error("payment failed", { orderId: 12, error });
 * ```
 */
export type LogFields = Readonly<Record<string, unknown>>;

/**
 * Writes records. `log` from `whippet-lang/log` and `ctx.log` in requests are loggers.
 *
 * @example
 * ```ts
 * log.info("user signed in", { userId: 7 });
 * log.channel("audit").warn("role changed", { userId: 7, role: "admin" });
 * const jobs = log.child({ job: "emails:welcome" });
 * ```
 */
export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  /** A logger that adds `fields` to every record. */
  child(fields: LogFields): Logger;
  /** A logger that writes to the named channels instead of the default ones. */
  channel(...names: string[]): Logger;
}

/**
 * What {@link createLogger} takes.
 *
 * @example
 * ```ts
 * const options: CreateLoggerOptions = { channels: { console: consoleChannel({ format: "json" }) }, default: ["console"] };
 * ```
 */
export interface CreateLoggerOptions {
  readonly channels: Readonly<Record<string, LogChannel>>;
  /** The channels of `log.info(...)` without `channel()`. Default: every channel. */
  readonly default?: readonly string[];
  /** More keys whose values are replaced by `"[redacted]"`, next to the built-in ones. */
  readonly redact?: readonly string[];
  /** The clock, for tests. */
  readonly now?: () => Date;
}

const rank = (level: LogLevel): number => LOG_LEVELS.indexOf(level);

/**
 * Receives every record from `level` up of every logger in the process, whatever its channels: the OpenTelemetry
 * logs signal (decision 0761). Called synchronously, so it sees the async context (the current span) of the code
 * that logged.
 *
 * @example
 * ```ts
 * const tap: LogTap = { level: "info", write: (record) => exporter.add(record) };
 * ```
 */
export interface LogTap {
  readonly level: LogLevel;
  write(record: LogRecord): void;
}

let tap: LogTap | null = null;

/**
 * Installs the process's log tap; `null` removes it. The plugin installs one when telemetry exports logs.
 *
 * @example
 * ```ts
 * setLogTap({ level: "info", write: (record) => logs.add(toOtlp(record)) });
 * ```
 */
export function setLogTap(next: LogTap | null): void {
  tap = next;
}

/**
 * Whether `value` names a level.
 *
 * @example
 * ```ts
 * isLogLevel("warn"); // true
 * isLogLevel("verbose"); // false
 * ```
 */
export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === "string" && (LOG_LEVELS as readonly string[]).includes(value);
}

/**
 * Creates a logger over named channels. Unknown channel names in `default` or `channel()` throw, so a typo never
 * loses records silently.
 *
 * @example
 * ```ts
 * const logger = createLogger({ channels: { console: consoleChannel(), audit: fileChannel({ path: "logs/audit.log" }) }, default: ["console"] });
 * logger.info("started", { port: 3000 });
 * logger.channel("audit").info("export downloaded", { userId: 7 });
 * ```
 */
export function createLogger(options: CreateLoggerOptions): Logger & { close(): Promise<void> } {
  const isSecret = secretKeys(options.redact);
  const now = options.now ?? (() => new Date());
  const pick = (names: readonly string[]): LogChannel[] =>
    names.map((name) => {
      const channel = options.channels[name];
      if (channel === undefined) {
        const known = Object.keys(options.channels).join(", ") || "none";
        throw new TypeError(`log.channel(${JSON.stringify(name)}): no such channel. Channels: ${known}.`);
      }
      return channel;
    });
  const defaults = pick(options.default ?? Object.keys(options.channels));
  const make = (channels: readonly LogChannel[], bound: LogFields): Logger => {
    const write = (level: LogLevel, message: string, fields: LogFields | undefined): void => {
      const targets = channels.filter((channel) => rank(level) >= rank(channel.level));
      const observer = tap;
      const tapped = observer !== null && rank(level) >= rank(observer.level);
      if (targets.length === 0 && !tapped) return;
      // `redact` returns an object for an object; the cast only restores the record type it walked.
      const all = redact({ ...bound, ...fields }, isSecret) as Record<string, unknown>;
      const { requestId, ...rest } = all;
      const record: LogRecord = {
        time: now().toISOString(),
        level,
        message,
        ...(typeof requestId === "string" ? { requestId } : {}),
        fields: rest,
      };
      for (const channel of targets) {
        try {
          channel.write(record);
        } catch (error) {
          // A broken channel must not break the request that logged; the console still hears about it.
          console.error("[whippet] a log channel failed:", error);
        }
      }
      if (tapped) {
        try {
          observer.write(record);
        } catch (error) {
          console.error("[whippet] the log export failed:", error);
        }
      }
    };
    return {
      debug: (message, fields) => {
        write("debug", message, fields);
      },
      info: (message, fields) => {
        write("info", message, fields);
      },
      warn: (message, fields) => {
        write("warn", message, fields);
      },
      error: (message, fields) => {
        write("error", message, fields);
      },
      child: (fields) => make(channels, { ...bound, ...fields }),
      channel: (...names) => make(pick(names), bound),
    };
  };
  return {
    ...make(defaults, {}),
    async close() {
      for (const channel of Object.values(options.channels)) await channel.close?.();
    },
  };
}
