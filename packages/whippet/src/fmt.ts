/**
 * `whippet fmt [--check] [paths]`: formats `.whip` files with Prettier and `prettier-plugin-whippet`.
 *
 * Both are optional: `whippet-lang` must not depend on Prettier for rendering, so they are loaded only when
 * formatting is asked for, with a clear message when they are missing (decision 0073). A file with errors is
 * reported with the compiler's diagnostics and left untouched.
 */
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { formatDiagnostic } from "./compiler/codeframe";
import { parse } from "./compiler/parser";

/** The part of Prettier's API that formatting uses. */
interface Prettier {
  format(source: string, options: object): Promise<string>;
  resolveConfig(file: string): Promise<object | null>;
}

interface Formatter {
  readonly prettier: Prettier;
  readonly plugin: object;
}

/**
 * Thrown when Prettier or the plugin is not installed.
 *
 * @example
 * ```ts
 * new FormatterMissingError("prettier").message; // "whippet fmt needs `prettier`, which is not installed. …"
 * ```
 */
export class FormatterMissingError extends Error {
  constructor(name: string) {
    super(
      `whippet fmt needs \`${name}\`, which is not installed.\n` +
        "Install both formatter packages as dev dependencies: bun add -d prettier prettier-plugin-whippet",
    );
    this.name = "FormatterMissingError";
  }
}

/**
 * Thrown for a file that cannot be formatted because it has errors. `message` holds the code frames.
 *
 * @example
 * ```ts
 * await format("p(title=x)", "Bad.whip"); // throws FormatError: error WHIP2004: …
 * ```
 */
export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormatError";
  }
}

function isPrettier(value: unknown): value is Prettier {
  return (
    typeof value === "object" &&
    value !== null &&
    "format" in value &&
    typeof value.format === "function" &&
    "resolveConfig" in value &&
    typeof value.resolveConfig === "function"
  );
}

/**
 * Loads an optional package the way Prettier finds plugins: from the project first, so the project's own
 * versions are used, then from wherever `whippet-lang` is installed.
 */
async function load(name: string, from: string): Promise<unknown> {
  let url: string;
  try {
    url = pathToFileURL(Bun.resolveSync(name, from)).href;
  } catch {
    url = name;
  }
  try {
    // A variable specifier also keeps bundlers from trying to include these optional packages.
    const loaded: unknown = await import(url);
    return loaded;
  } catch {
    throw new FormatterMissingError(name);
  }
}

const formatters = new Map<string, Promise<Formatter>>();

function loadFormatter(from: string): Promise<Formatter> {
  const cached = formatters.get(from);
  if (cached !== undefined) return cached;
  const loading = (async () => {
    const prettier = await load("prettier", from);
    const plugin = await load("prettier-plugin-whippet", from);
    if (!isPrettier(prettier)) throw new FormatterMissingError("prettier@3");
    if (typeof plugin !== "object" || plugin === null) throw new FormatterMissingError("prettier-plugin-whippet");
    return { prettier, plugin };
  })();
  formatters.set(from, loading);
  // A failed load is not cached, so installing the packages and trying again works in the same process.
  void loading.catch(() => formatters.delete(from));
  return loading;
}

/** Options for {@link format}. */
export interface FormatOptions {
  /** Directory to load `prettier` and `prettier-plugin-whippet` from. Defaults to `process.cwd()`. */
  readonly formatterFrom?: string;
  /** The file on disk, to find the Prettier config that applies to it. Defaults to `filename` from the cwd. */
  readonly path?: string;
}

/**
 * Formats one `.whip` source in canonical style, using the Prettier config that applies to `filename`.
 * Throws {@link FormatError} with code frames when the source has errors.
 *
 * @example
 * ```ts
 * await format("p(  class=\"note\" ) Hi\n", "views/Note.whip"); // 'p(class="note") Hi\n'
 * ```
 */
export async function format(source: string, filename: string, options: FormatOptions = {}): Promise<string> {
  const errors = parse(source, filename).diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) {
    throw new FormatError(errors.map((d) => formatDiagnostic(d, source, filename)).join("\n\n"));
  }
  const loneReturn = /\r(?!\n)/.exec(source);
  if (loneReturn !== null) {
    // Prettier reads a lone `\r` as a line break before any plugin sees the text; Whippet reads it as text.
    // Rewriting the file would change what it means, so it is refused.
    const line = source.slice(0, loneReturn.index).split("\n").length;
    throw new FormatError(
      `${filename}:${String(line)}: a carriage return that does not end a line. Remove it, then format again.`,
    );
  }
  const { prettier, plugin } = await loadFormatter(options.formatterFrom ?? process.cwd());
  const config = (await prettier.resolveConfig(options.path ?? resolve(filename))) ?? {};
  const output = await prettier.format(source, { ...config, filepath: filename, parser: "whippet", plugins: [plugin] });
  // A formatter bug must never damage a file: refuse output that no longer parses.
  if (parse(output, filename).diagnostics.some((d) => d.severity === "error")) {
    throw new FormatError(`${filename}: the formatter produced invalid output, so the file was left unchanged.`);
  }
  return output;
}

/** Options for {@link fmt}. */
export interface FmtOptions {
  /** Only report files that are not formatted; write nothing. */
  readonly check: boolean;
  /** Directory paths are resolved against and printed relative to. Defaults to `process.cwd()`. */
  readonly cwd?: string;
  /** Receives one line per changed or unformatted file. */
  readonly log?: (line: string) => void;
  /** Receives diagnostics for files that could not be formatted. */
  readonly error?: (text: string) => void;
  /** Directory to load `prettier` and `prettier-plugin-whippet` from. Defaults to `cwd`. */
  readonly formatterFrom?: string;
}

/** What {@link fmt} did. Paths are relative to `cwd`. */
export interface FmtReport {
  readonly files: number;
  /** Files rewritten, or with `check`, files that would be. */
  readonly changed: readonly string[];
  /** Files that could not be read or formatted. */
  readonly failed: readonly string[];
}

const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "coverage"]);

async function collect(path: string, out: string[]): Promise<void> {
  const info = await stat(path);
  if (!info.isDirectory()) {
    out.push(path);
    return;
  }
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const child = join(path, entry.name);
    if (entry.isDirectory()) await collect(child, out);
    else if (entry.name.endsWith(".whip")) out.push(child);
  }
}

/**
 * Formats every `.whip` file under `paths` (files or directories), or checks them with `check`.
 * Directories skip `node_modules`, `dist`, `coverage` and hidden folders.
 *
 * @example
 * ```ts
 * const report = await fmt(["views"], { check: true });
 * report.changed; // ["views/Login.whip"] when that file is not formatted
 * ```
 */
export async function fmt(paths: readonly string[], options: FmtOptions): Promise<FmtReport> {
  const cwd = options.cwd ?? process.cwd();
  const log = options.log ?? (() => undefined);
  const error = options.error ?? (() => undefined);
  const files: string[] = [];
  const changed: string[] = [];
  const failed: string[] = [];
  for (const path of paths) {
    try {
      await collect(resolve(cwd, path), files);
    } catch {
      error(`whippet fmt: ${path}: no such file or directory.`);
      failed.push(path);
    }
  }
  for (const file of files) {
    const name = relative(cwd, file).replaceAll("\\", "/");
    let source: string;
    let output: string;
    try {
      source = await readFile(file, "utf8");
      output = await format(source, name, { formatterFrom: options.formatterFrom ?? cwd, path: file });
    } catch (problem) {
      if (problem instanceof FormatterMissingError) throw problem;
      error(problem instanceof Error ? problem.message : String(problem));
      failed.push(name);
      continue;
    }
    if (output === source) continue;
    changed.push(name);
    if (options.check) log(`Not formatted: ${name}`);
    else {
      await writeFile(file, output);
      log(`Formatted ${name}`);
    }
  }
  return { files: files.length, changed, failed };
}

const USAGE = "Usage: whippet fmt [--check] [paths...]";

/** Where {@link runFmt} writes, and the directories it works from (both default to `process.cwd()`). */
export interface FmtIo {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly cwd?: string;
  readonly formatterFrom?: string;
}

const consoleIo: FmtIo = {
  out: (line) => {
    console.log(line);
  },
  err: (line) => {
    console.error(line);
  },
};

/**
 * Runs `whippet fmt` with the arguments after `fmt` and returns the exit code: 0 when everything is (or now is)
 * formatted, 1 when `--check` finds unformatted files or a file has errors, 2 for bad arguments or a missing
 * formatter.
 *
 * @example
 * ```ts
 * process.exitCode = await runFmt(["--check", "views"]);
 * ```
 */
export async function runFmt(args: string[], io: FmtIo = consoleIo): Promise<number> {
  let check = false;
  const paths: string[] = [];
  for (const arg of args) {
    if (arg === "--check") check = true;
    else if (arg === "--help" || arg === "-h") {
      io.out(USAGE);
      return 0;
    } else if (arg.startsWith("-")) {
      io.err(`whippet fmt: unknown option ${arg}.\n${USAGE}`);
      return 2;
    } else paths.push(arg);
  }
  let report: FmtReport;
  try {
    report = await fmt(paths.length === 0 ? ["."] : paths, {
      check,
      ...(io.cwd === undefined ? {} : { cwd: io.cwd }),
      ...(io.formatterFrom === undefined ? {} : { formatterFrom: io.formatterFrom }),
      log: io.out,
      error: io.err,
    });
  } catch (problem) {
    if (!(problem instanceof FormatterMissingError)) throw problem;
    io.err(`whippet fmt: ${problem.message}`);
    return 2;
  }
  const { files, changed, failed } = report;
  const errors = failed.length === 0 ? "" : ` ${String(failed.length)} could not be formatted.`;
  if (check) {
    io.out(
      changed.length === 0
        ? `whippet fmt: all ${String(files - failed.length)} checked files are formatted.${errors}`
        : `whippet fmt: ${String(changed.length)} of ${String(files)} files are not formatted. Run \`whippet fmt\` to fix them.${errors}`,
    );
    return changed.length > 0 || failed.length > 0 ? 1 : 0;
  }
  io.out(`whippet fmt: formatted ${String(changed.length)} of ${String(files)} files.${errors}`);
  return failed.length > 0 ? 1 : 0;
}
