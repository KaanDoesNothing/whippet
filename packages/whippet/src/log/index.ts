/**
 * `whippet-lang/log` (decisions 0583 and 0584): `log` writes to the channels of the `logging` option, with levels,
 * redaction of secrets, and request ids on `ctx.log`.
 *
 * @example
 * ```ts
 * import { log } from "whippet-lang/log";
 *
 * log.info("import finished", { rows: 120 });
 * log.channel("audit").warn("role changed", { userId: 7 });
 * ```
 */
import { consoleChannel } from "./channels";
import { createLogger, type Logger } from "./logger";

export { createLogger, isLogLevel, LOG_LEVELS } from "./logger";
export type { CreateLoggerOptions, LogChannel, LogFields, Logger, LogLevel, LogRecord } from "./logger";
export { consoleChannel, fileChannel, jsonLine, prettyLine } from "./channels";
export type { ConsoleChannelOptions, FileChannelOptions } from "./channels";
export { loggerFromOptions } from "./config";
export type { LogChannelOption, LoggingOptions } from "./config";
export { redact, REDACTED, secretKeys } from "./redact";

/** Before the plugin starts (scripts, the CLI): the console, readable, everything from `debug`. */
const fallback = (): Logger =>
  createLogger({
    channels: { console: consoleChannel({ format: Bun.env.NODE_ENV === "production" ? "json" : "pretty" }) },
  });

let current: Logger | null = null;

/**
 * Makes `logger` the one behind `log`. The plugin calls it at startup with the logger of the `logging` option;
 * `null` goes back to the console default.
 *
 * @example
 * ```ts
 * configureLogging(loggerFromOptions(config.logging, { production, root }));
 * ```
 */
export function configureLogging(logger: Logger | null): void {
  current = logger;
}

/**
 * The app's logger: the one configured by the `logging` option once the plugin started, the console before.
 *
 * @example
 * ```ts
 * logger().warn("disk almost full", { free: "2gb" });
 * ```
 */
export function logger(): Logger {
  current ??= fallback();
  return current;
}

/**
 * The app's logger, for code without a request. Inside a request prefer `ctx.log`, which adds the request id.
 *
 * @example
 * ```ts
 * import { log } from "whippet-lang/log";
 *
 * log.error("sync failed", { error });
 * ```
 */
export const log: Logger = {
  debug: (message, fields) => {
    logger().debug(message, fields);
  },
  info: (message, fields) => {
    logger().info(message, fields);
  },
  warn: (message, fields) => {
    logger().warn(message, fields);
  },
  error: (message, fields) => {
    logger().error(message, fields);
  },
  child: (fields) => logger().child(fields),
  channel: (...names) => logger().channel(...names),
};

const ids = new WeakMap<Request, string>();

/**
 * The id of a request: the same for `ctx.log` records and the error id shown on the error page (decision 0584),
 * made once per request.
 *
 * @example
 * ```ts
 * requestId(request); // "3f2b8c1e-..."
 * ```
 */
export function requestId(request: Request): string {
  let id = ids.get(request);
  if (id === undefined) {
    id = crypto.randomUUID();
    ids.set(request, id);
  }
  return id;
}
