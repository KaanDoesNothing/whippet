/**
 * The built-in log channels (decision 0583): the console, readable in development and JSON lines in production,
 * and a file that rotates by size.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";
import type { LogChannel, LogLevel, LogRecord } from "./logger";

/**
 * Turns a record into one JSON line, the format log collectors read.
 *
 * @example
 * ```ts
 * jsonLine(record); // '{"time":"...","level":"info","message":"started","port":3000}'
 * ```
 */
export function jsonLine(record: LogRecord): string {
  const { fields, ...head } = record;
  // The record's own keys win over fields of the same name.
  return JSON.stringify({ ...fields, ...head });
}

const COLORS: Readonly<Record<LogLevel, string>> = {
  debug: "\x1b[90m",
  info: "\x1b[36m",
  warn: "\x1b[33m",
  error: "\x1b[31m",
};

const plain = (value: unknown): string =>
  typeof value === "string" && /^[^\s"=]+$/.test(value) ? value : JSON.stringify(value);

/**
 * Turns a record into a short line for people: time, level, message, then `key=value` pairs. An `error` field's
 * stack follows on its own lines.
 *
 * @example
 * ```ts
 * prettyLine(record, false); // '10:00:00.000 INFO  started port=3000'
 * ```
 */
export function prettyLine(record: LogRecord, color: boolean): string {
  const time = record.time.slice(11, 23);
  const level = record.level.toUpperCase().padEnd(5);
  const { error, ...rest } = record.fields;
  const pairs = Object.entries(record.requestId === undefined ? rest : { requestId: record.requestId, ...rest }).map(
    ([key, value]) => `${key}=${plain(value)}`,
  );
  const head = color ? `\x1b[90m${time}\x1b[0m ${COLORS[record.level]}${level}\x1b[0m` : `${time} ${level}`;
  let line = [head, record.message, ...pairs].join(" ");
  if (typeof error === "object" && error !== null) {
    const stack: unknown = Reflect.get(error, "stack") ?? Reflect.get(error, "message");
    line += `\n${typeof stack === "string" ? stack : JSON.stringify(error)}`;
  } else if (error !== undefined) {
    line += ` error=${plain(error)}`;
  }
  return line;
}

/**
 * Options of {@link consoleChannel}.
 *
 * @example
 * ```ts
 * const options: ConsoleChannelOptions = { format: "json", level: "info" };
 * ```
 */
export interface ConsoleChannelOptions {
  /** `"pretty"` for people (the default in development), `"json"` for collectors (the default in production). */
  readonly format?: "pretty" | "json";
  readonly level?: LogLevel;
  /** Colors in pretty lines. Default: when stdout is a terminal and `NO_COLOR` is unset. */
  readonly color?: boolean;
}

/**
 * Writes records to the console: `debug` and `info` to stdout, `warn` and `error` to stderr.
 *
 * @example
 * ```ts
 * createLogger({ channels: { console: consoleChannel({ format: "pretty" }) } });
 * ```
 */
export function consoleChannel(options: ConsoleChannelOptions = {}): LogChannel {
  const format = options.format ?? "pretty";
  const color = options.color ?? (process.stdout.isTTY && Bun.env.NO_COLOR === undefined);
  return {
    level: options.level ?? "debug",
    write(record) {
      const line = format === "json" ? jsonLine(record) : prettyLine(record, color);
      if (record.level === "error") console.error(line);
      else if (record.level === "warn") console.warn(line);
      else console.log(line);
    },
  };
}

/**
 * Options of {@link fileChannel}.
 *
 * @example
 * ```ts
 * const options: FileChannelOptions = { path: "/srv/app/logs/app.log", maxSize: 10 * 1024 * 1024, maxFiles: 5 };
 * ```
 */
export interface FileChannelOptions {
  /** The file, created with its folder when missing. */
  readonly path: string;
  /** Bytes before the file is rotated. Default 10 MiB. */
  readonly maxSize?: number;
  /** Rotated files kept next to the live one (`app.log.1` is the newest). Default 5. */
  readonly maxFiles?: number;
  readonly level?: LogLevel;
}

/**
 * Appends JSON lines to a file, rotating it when the next line would pass `maxSize`: `app.log` becomes
 * `app.log.1`, `app.log.1` becomes `app.log.2`, and the oldest beyond `maxFiles` is deleted. Writes are
 * synchronous, so lines are never interleaved or lost on a crash.
 *
 * @example
 * ```ts
 * createLogger({ channels: { file: fileChannel({ path: "logs/app.log", maxFiles: 3 }) } });
 * ```
 */
export function fileChannel(options: FileChannelOptions): LogChannel {
  const maxSize = options.maxSize ?? 10 * 1024 * 1024;
  const maxFiles = options.maxFiles ?? 5;
  let size: number | null = null;
  const rotate = (): void => {
    rmSync(`${options.path}.${String(maxFiles)}`, { force: true });
    for (let n = maxFiles - 1; n >= 1; n -= 1) {
      const from = `${options.path}.${String(n)}`;
      if (existsSync(from)) renameSync(from, `${options.path}.${String(n + 1)}`);
    }
    if (maxFiles > 0) renameSync(options.path, `${options.path}.1`);
    else rmSync(options.path, { force: true });
    size = 0;
  };
  return {
    level: options.level ?? "debug",
    write(record) {
      const line = `${jsonLine(record)}\n`;
      const bytes = Buffer.byteLength(line);
      if (size === null) {
        mkdirSync(dirname(options.path), { recursive: true });
        size = existsSync(options.path) ? statSync(options.path).size : 0;
      }
      if (size > 0 && size + bytes > maxSize) rotate();
      appendFileSync(options.path, line);
      size += bytes;
    },
  };
}
