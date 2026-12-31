import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  configureLogging,
  consoleChannel,
  createLogger,
  fileChannel,
  isLogLevel,
  jsonLine,
  log,
  logger,
  loggerFromOptions,
  prettyLine,
  redact,
  REDACTED,
  requestId,
  secretKeys,
  type LogRecord,
} from "../../src/log/index";

const at = new Date("2026-12-30T10:00:00.000Z");

function memory(level: LogRecord["level"] = "debug"): {
  records: LogRecord[];
  channel: { level: typeof level; write(record: LogRecord): void };
} {
  const records: LogRecord[] = [];
  return { records, channel: { level, write: (record) => void records.push(record) } };
}

afterEach(() => {
  configureLogging(null);
});

describe("redact", () => {
  test("replaces secret keys at any depth, in headers and in strings", () => {
    const headers = new Headers({ authorization: "Bearer abc", accept: "text/html", cookie: "a=1" });
    const out = redact(
      {
        user: "ada",
        password: "x",
        nested: { apiKey: "k", list: [{ "Set-Cookie": "s=1" }], note: "sent Bearer abc.def to them" },
        headers,
        params: new URLSearchParams("token=1&page=2"),
        when: at,
        big: 10n,
        fn: () => 1,
      },
      secretKeys(["ssn"]),
    );
    expect(out).toEqual({
      user: "ada",
      password: REDACTED,
      nested: { apiKey: REDACTED, list: [{ "Set-Cookie": REDACTED }], note: `sent Bearer ${REDACTED} to them` },
      headers: { accept: "text/html", authorization: REDACTED, cookie: REDACTED },
      params: { token: REDACTED, page: "2" },
      when: at.toISOString(),
      big: "10",
    });
    expect(redact({ SSN: "1", s_s_n: "2" }, secretKeys(["ssn"]))).toEqual({ SSN: REDACTED, s_s_n: REDACTED });
  });

  test("turns errors into fields and cuts cycles, depth and invalid dates", () => {
    const cycle: Record<string, unknown> = { name: "a" };
    cycle.self = cycle;
    const error = new Error("failed with Basic dXNlcjpwYXNz", { cause: new TypeError("inner") });
    const out = redact(
      { cycle, error, bad: new Date(Number.NaN), deep: { a: { b: { c: { d: { e: { f: 1 } } } } } } },
      secretKeys(),
    );
    expect(out).toMatchObject({
      cycle: { name: "a", self: "[circular]" },
      error: {
        name: "Error",
        message: `failed with Basic ${REDACTED}`,
        cause: { name: "TypeError", message: "inner" },
      },
      bad: null,
      deep: { a: { b: { c: { d: { e: "[deep]" } } } } },
    });
    const plain = redact(new Error("x", { cause: "why" }), secretKeys());
    expect(plain).toMatchObject({ cause: "why" });
  });
});

describe("createLogger", () => {
  test("writes to the default channels with levels, fields, children and request ids", () => {
    const all = memory();
    const warnings = memory("warn");
    const logger = createLogger({ channels: { all: all.channel, warnings: warnings.channel }, now: () => at });
    logger.debug("one", { token: "t", n: 1 });
    logger.child({ requestId: "r-1", user: 7 }).warn("two");
    logger.info("three");
    logger.error("four");
    expect(all.records.map((record) => record.message)).toEqual(["one", "two", "three", "four"]);
    expect(all.records[0]).toEqual({
      time: at.toISOString(),
      level: "debug",
      message: "one",
      fields: { token: REDACTED, n: 1 },
    });
    expect(all.records[1]).toEqual({
      time: at.toISOString(),
      level: "warn",
      message: "two",
      requestId: "r-1",
      fields: { user: 7 },
    });
    expect(warnings.records.map((record) => record.message)).toEqual(["two", "four"]);
  });

  test("channel() picks channels, default limits them, and unknown names throw", () => {
    const a = memory();
    const b = memory();
    const logger = createLogger({ channels: { a: a.channel, b: b.channel }, default: ["a"] });
    logger.info("to a");
    logger.channel("b").info("to b");
    logger.channel("a", "b").child({ x: 1 }).info("to both");
    expect(a.records.map((record) => record.message)).toEqual(["to a", "to both"]);
    expect(b.records.map((record) => record.message)).toEqual(["to b", "to both"]);
    expect(() => logger.channel("c")).toThrow('log.channel("c"): no such channel. Channels: a, b.');
    expect(() => createLogger({ channels: {}, default: ["x"] })).toThrow("Channels: none.");
  });

  test("a failing channel is reported on the console and the others still write", async () => {
    const error = spyOn(console, "error").mockImplementation(() => undefined);
    const ok = memory();
    let closed = 0;
    const logger = createLogger({
      channels: {
        broken: {
          level: "debug",
          write: () => {
            throw new Error("disk full");
          },
          close: () => void (closed += 1),
        },
        ok: ok.channel,
      },
    });
    logger.info("still here");
    expect(ok.records).toHaveLength(1);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
    await logger.close();
    expect(closed).toBe(1);
  });

  test("isLogLevel", () => {
    expect(isLogLevel("warn")).toBe(true);
    expect(isLogLevel("verbose")).toBe(false);
    expect(isLogLevel(3)).toBe(false);
  });
});

describe("formats", () => {
  const record: LogRecord = {
    time: at.toISOString(),
    level: "error",
    message: "payment failed",
    requestId: "r-9",
    fields: { orderId: 12, note: "two words", error: { name: "Error", message: "no", stack: "Error: no\n    at x" } },
  };

  test("jsonLine keeps the record's keys over fields of the same name", () => {
    const line = JSON.parse(jsonLine({ ...record, fields: { level: "spoofed", orderId: 12 } })) as Record<
      string,
      unknown
    >;
    expect(line).toEqual({
      time: record.time,
      level: "error",
      message: "payment failed",
      requestId: "r-9",
      orderId: 12,
    });
  });

  test("prettyLine shows time, level, pairs and the stack", () => {
    expect(prettyLine(record, false)).toBe(
      '10:00:00.000 ERROR payment failed requestId=r-9 orderId=12 note="two words"\nError: no\n    at x',
    );
    expect(prettyLine({ ...record, fields: { error: "plain" } }, false)).toBe(
      "10:00:00.000 ERROR payment failed requestId=r-9 error=plain",
    );
    expect(prettyLine({ ...record, fields: { error: { code: 1 } } }, false)).toContain('{"code":1}');
    expect(prettyLine({ time: record.time, level: "info", message: "m", fields: {} }, true)).toContain("\x1b[36mINFO");
  });

  test("consoleChannel writes each level to its stream", () => {
    const out = spyOn(console, "log").mockImplementation(() => undefined);
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    const error = spyOn(console, "error").mockImplementation(() => undefined);
    const logger = createLogger({
      channels: { console: consoleChannel({ format: "json", color: false }) },
      now: () => at,
    });
    logger.debug("d");
    logger.warn("w");
    logger.error("e");
    createLogger({ channels: { console: consoleChannel({ color: false }) }, now: () => at }).info("i");
    expect(out.mock.calls.map((call) => String(call[0]))).toEqual([
      jsonLine({ time: at.toISOString(), level: "debug", message: "d", fields: {} }),
      "10:00:00.000 INFO  i",
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    out.mockRestore();
    warn.mockRestore();
    error.mockRestore();
  });
});

describe("fileChannel", () => {
  test("appends JSON lines and rotates by size, keeping maxFiles", () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-log-"));
    try {
      const path = join(dir, "logs", "app.log");
      const logger = createLogger({
        channels: { file: fileChannel({ path, maxSize: 200, maxFiles: 2 }) },
        now: () => at,
      });
      for (let i = 0; i < 8; i += 1) logger.info(`line ${String(i)}`, { padding: "x".repeat(40) });
      expect(existsSync(`${path}.1`)).toBe(true);
      expect(existsSync(`${path}.2`)).toBe(true);
      expect(existsSync(`${path}.3`)).toBe(false);
      const last = readFileSync(path, "utf8").trim().split("\n").at(-1) ?? "";
      expect(JSON.parse(last)).toMatchObject({ message: "line 7" });
      // An existing file's size counts from the start; maxFiles 0 keeps no rotated file.
      const single = join(dir, "single.log");
      writeFileSync(single, "x".repeat(190));
      const one = createLogger({ channels: { file: fileChannel({ path: single, maxSize: 200, maxFiles: 0 }) } });
      one.info("rotates at once");
      expect(existsSync(`${single}.1`)).toBe(false);
      expect(readFileSync(single, "utf8")).toContain("rotates at once");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("loggerFromOptions", () => {
  test("defaults to the console: pretty in development, JSON in production", () => {
    const out = spyOn(console, "log").mockImplementation(() => undefined);
    loggerFromOptions(undefined, { production: false, root: "." }).debug("dev");
    loggerFromOptions(undefined, { production: true, root: "." }).debug("hidden");
    loggerFromOptions(undefined, { production: true, root: "." }).info("prod");
    expect(out).toHaveBeenCalledTimes(2);
    expect(String(out.mock.calls[1]?.[0])).toStartWith("{");
    out.mockRestore();
  });

  test("builds file and custom channels relative to the root", async () => {
    const dir = mkdtempSync(join(tmpdir(), "whippet-log-"));
    try {
      const seen: LogRecord[] = [];
      let closed = false;
      const logger = loggerFromOptions(
        {
          level: "info",
          channels: {
            file: { driver: "file", path: "logs/app.log", maxSize: "1kb" },
            abs: { driver: "file", path: join(dir, "abs.log") },
            custom: { driver: "custom", write: (record) => void seen.push(record), level: "debug" },
            closing: { driver: "custom", write: () => undefined, close: () => void (closed = true) },
            console: { driver: "console", format: "json" },
          },
          default: ["file", "abs", "custom", "closing"],
          redact: ["pin"],
        },
        { production: false, root: dir },
      );
      logger.debug("debug reaches only custom");
      logger.info("saved", { pin: "1234" });
      expect(seen.map((record) => record.message)).toEqual(["debug reaches only custom", "saved"]);
      expect(seen[1]?.fields).toEqual({ pin: REDACTED });
      expect(readFileSync(join(dir, "logs", "app.log"), "utf8")).toContain('"pin":"[redacted]"');
      expect(readFileSync(join(dir, "abs.log"), "utf8")).toContain("saved");
      await logger.close();
      expect(closed).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("refuses bad options with the usual message", () => {
    const build = (options: unknown) => () => loggerFromOptions(options as never, { production: false, root: "." });
    expect(build({ level: "loud" })).toThrow(
      'whippet: logging.level: "loud" is not a level. Use one of debug, info, warn, error.',
    );
    expect(build({ channels: {} })).toThrow("whippet: logging.channels: is empty.");
    expect(build({ channels: { c: { driver: "console", level: "x" } } })).toThrow("logging.channels.c.level");
    expect(build({ channels: { c: { driver: "console", format: "xml" } } })).toThrow("logging.channels.c.format");
    expect(build({ channels: { f: { driver: "file" } } })).toThrow("logging.channels.f.path: is missing");
    expect(build({ channels: { f: { driver: "file", path: "a.log", maxFiles: -1 } } })).toThrow(
      "logging.channels.f.maxFiles",
    );
    expect(build({ channels: { f: { driver: "file", path: "a.log", maxSize: "lots" } } })).toThrow(
      "logging.channels.f.maxSize",
    );
    expect(build({ channels: { c: { driver: "custom" } } })).toThrow("logging.channels.c.write: must be a function");
    expect(build({ channels: { c: { driver: "kafka" } } })).toThrow(
      'logging.channels.c.driver: "kafka" is not a driver',
    );
    expect(build({ default: ["nope"] })).toThrow(
      'whippet: logging.default: names "nope", which is not a channel. Use one of console.',
    );
  });
});

describe("log and requestId", () => {
  test("log writes through the configured logger, the console before", () => {
    const out = spyOn(console, "log").mockImplementation(() => undefined);
    log.info("before");
    expect(out).toHaveBeenCalledTimes(1);
    out.mockRestore();
    const sink = memory();
    configureLogging(createLogger({ channels: { sink: sink.channel, other: memory().channel } }));
    log.debug("d");
    log.info("i");
    log.warn("w");
    log.error("e");
    log.child({ a: 1 }).info("child");
    log.channel("sink").info("channel");
    expect(sink.records.map((record) => record.message)).toEqual(["d", "i", "w", "e", "child", "channel"]);
    expect(logger()).toBeDefined();
  });

  test("requestId is stable per request", () => {
    const a = new Request("http://x/");
    const b = new Request("http://x/");
    expect(requestId(a)).toBe(requestId(a));
    expect(requestId(a)).not.toBe(requestId(b));
  });
});
