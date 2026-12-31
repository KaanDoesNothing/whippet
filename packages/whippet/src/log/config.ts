/**
 * The `logging` option (decision 0583): channels by name, the default ones, the minimum level and extra keys to
 * redact. Checked at startup with the usual `whippet: logging...: <problem>. <fix>.` errors.
 */
import { isAbsolute, resolve } from "node:path";
import { parseSize, type SizeString } from "../server/size";
import { consoleChannel, fileChannel } from "./channels";
import {
  createLogger,
  isLogLevel,
  LOG_LEVELS,
  type LogChannel,
  type Logger,
  type LogLevel,
  type LogRecord,
} from "./logger";

/**
 * One channel of the `logging` option.
 *
 * @example
 * ```ts
 * const channels: Record<string, LogChannelOption> = {
 *   console: { driver: "console" },
 *   file: { driver: "file", path: "logs/app.log", maxSize: "10mb", maxFiles: 5 },
 *   audit: { driver: "custom", write: (record) => void sendToSiem(record) },
 * };
 * ```
 */
export type LogChannelOption =
  | { readonly driver: "console"; readonly format?: "pretty" | "json"; readonly level?: LogLevel }
  | {
      readonly driver: "file";
      /** Relative to the project root. */
      readonly path: string;
      /** Bytes or `"10mb"`. Default `"10mb"`. */
      readonly maxSize?: number | SizeString;
      /** Default 5. */
      readonly maxFiles?: number;
      readonly level?: LogLevel;
    }
  | {
      readonly driver: "custom";
      readonly write: (record: LogRecord) => void;
      readonly close?: () => void | Promise<void>;
      readonly level?: LogLevel;
    };

/**
 * The `logging` option of `whippet.config.ts`.
 *
 * @example
 * ```ts
 * defineConfig({
 *   secret,
 *   logging: {
 *     level: "info",
 *     channels: { console: { driver: "console" }, file: { driver: "file", path: "logs/app.log" } },
 *     default: ["console", "file"],
 *     redact: ["ssn"],
 *   },
 * });
 * ```
 */
export interface LoggingOptions {
  /** The minimum level of every channel without its own. Default `"debug"` in development, `"info"` in production. */
  readonly level?: LogLevel;
  /** Default: `{ console: { driver: "console" } }`. */
  readonly channels?: Readonly<Record<string, LogChannelOption>>;
  /** The channels `log.info(...)` writes to. Default: every channel. */
  readonly default?: readonly string[];
  /** More field names whose values are replaced by `"[redacted]"`. */
  readonly redact?: readonly string[];
}

function fail(key: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: logging${key}: ${problem}. ${fix}.`);
}

function channelOf(
  name: string,
  option: LogChannelOption,
  level: LogLevel,
  production: boolean,
  root: string,
): LogChannel {
  const key = `.channels.${name}`;
  const own = option.level ?? level;
  if (!isLogLevel(own))
    fail(`${key}.level`, `${JSON.stringify(own)} is not a level`, `Use one of ${LOG_LEVELS.join(", ")}`);
  switch (option.driver) {
    case "console": {
      // Plain JavaScript configs may hold any value, whatever the type says.
      const format: unknown = option.format;
      if (format !== undefined && format !== "pretty" && format !== "json") {
        fail(`${key}.format`, `${JSON.stringify(format)} is not a format`, 'Use "pretty" or "json"');
      }
      return consoleChannel({ format: option.format ?? (production ? "json" : "pretty"), level: own });
    }
    case "file": {
      if (typeof option.path !== "string" || option.path === "")
        fail(`${key}.path`, "is missing", 'Give a file, such as "logs/app.log"');
      const maxFiles = option.maxFiles ?? 5;
      if (!Number.isInteger(maxFiles) || maxFiles < 0)
        fail(`${key}.maxFiles`, "must be a whole number from 0", "Such as 5");
      return fileChannel({
        path: isAbsolute(option.path) ? option.path : resolve(root, option.path),
        maxSize: parseSize(option.maxSize ?? "10mb", `logging${key}.maxSize`),
        maxFiles,
        level: own,
      });
    }
    case "custom":
      if (typeof option.write !== "function") fail(`${key}.write`, "must be a function", "Pass write: (record) => ...");
      return option.close === undefined
        ? { level: own, write: option.write }
        : { level: own, write: option.write, close: option.close };
    default: {
      // Reached only by plain JavaScript configs, which the type does not cover.
      const driver: unknown = Reflect.get(option, "driver");
      return fail(`${key}.driver`, `${JSON.stringify(driver)} is not a driver`, 'Use "console", "file" or "custom"');
    }
  }
}

/**
 * Builds the app's logger from the `logging` option.
 *
 * @example
 * ```ts
 * const logger = loggerFromOptions({ channels: { file: { driver: "file", path: "logs/app.log" } } }, { production: true, root });
 * ```
 */
export function loggerFromOptions(
  options: LoggingOptions | undefined,
  context: { readonly production: boolean; readonly root: string },
): Logger & { close(): Promise<void> } {
  const level = options?.level ?? (context.production ? "info" : "debug");
  if (!isLogLevel(level))
    fail(".level", `${JSON.stringify(level)} is not a level`, `Use one of ${LOG_LEVELS.join(", ")}`);
  const entries = Object.entries(options?.channels ?? { console: { driver: "console" } });
  if (entries.length === 0) fail(".channels", "is empty", 'Add one, such as console: { driver: "console" }');
  const channels = Object.fromEntries(
    entries.map(([name, option]) => [name, channelOf(name, option, level, context.production, context.root)]),
  );
  for (const name of options?.default ?? []) {
    if (!Object.hasOwn(channels, name)) {
      fail(
        ".default",
        `names ${JSON.stringify(name)}, which is not a channel`,
        `Use one of ${Object.keys(channels).join(", ")}`,
      );
    }
  }
  return createLogger({
    channels,
    ...(options?.default === undefined ? {} : { default: options.default }),
    ...(options?.redact === undefined ? {} : { redact: options.redact }),
  });
}
