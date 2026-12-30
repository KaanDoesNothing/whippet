/**
 * Runs Sass or Less over a stylesheet (decision 0153) and reports their errors with a 1-based line and column, so
 * the loader can point at the `.whip` or stylesheet line.
 */
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPackage, member } from "./packages";

/** A stylesheet language Whippet can compile. */
export type StyleLang = "css" | "scss" | "sass" | "less";

/**
 * A preprocessor or PostCSS error. `line` and `column` are 1-based and refer to `file`; they are `null` when the
 * tool gave no position.
 *
 * @example
 * ```ts
 * throw new StyleError("Undefined variable.", "/app/Card.whip", 3, 10);
 * ```
 */
export class StyleError extends Error {
  readonly file: string | null;
  readonly line: number | null;
  readonly column: number | null;

  constructor(message: string, file: string | null, line: number | null, column: number | null) {
    super(message);
    this.name = "StyleError";
    this.file = file;
    this.line = line;
    this.column = column;
  }
}

const LANG_BY_EXTENSION: Readonly<Record<string, StyleLang>> = {
  ".css": "css",
  ".scss": "scss",
  ".sass": "sass",
  ".less": "less",
};

/**
 * The language of a stylesheet file, from its extension; `null` for any other file.
 *
 * @example
 * ```ts
 * langOf("app/theme.scss"); // "scss"
 * ```
 */
export function langOf(file: string): StyleLang | null {
  const dot = file.lastIndexOf(".");
  return dot === -1 ? null : (LANG_BY_EXTENSION[file.slice(dot).toLowerCase()] ?? null);
}

const num = (value: unknown): number | null => (typeof value === "number" ? value : null);

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

async function runSass(lang: "scss" | "sass", source: string, file: string, root: string): Promise<string> {
  const sass = await loadPackage("sass", root, lang === "sass" ? "Sass" : "SCSS");
  const compileString = member(sass, "compileString");
  if (typeof compileString !== "function")
    throw new StyleError("The `sass` package has no compileString.", null, null, null);
  try {
    const result: unknown = Reflect.apply(compileString, undefined, [
      source,
      {
        syntax: lang === "sass" ? "indented" : "scss",
        url: pathToFileURL(file),
        loadPaths: [dirname(file)],
        style: "expanded",
      },
    ]);
    return text(member(result, "css"), "");
  } catch (error) {
    // A Sass exception carries `sassMessage` and a `span` with 0-based positions and the URL of the file.
    const span = member(error, "span");
    const start = member(span, "start");
    const url = member(span, "url");
    const line = num(member(start, "line"));
    const column = num(member(start, "column"));
    const where = url instanceof URL && url.protocol === "file:" ? fileURLToPath(url) : null;
    const message = text(member(error, "sassMessage"), error instanceof Error ? error.message : String(error));
    throw new StyleError(message, where, line === null ? null : line + 1, column === null ? null : column + 1);
  }
}

async function runLess(source: string, file: string, root: string): Promise<string> {
  const less = await loadPackage("less", root, "Less");
  const render = member(less, "render");
  if (typeof render !== "function") throw new StyleError("The `less` package has no render.", null, null, null);
  try {
    const result: unknown = await Reflect.apply(render, less, [source, { filename: file, paths: [dirname(file)] }]);
    return text(member(result, "css"), "");
  } catch (error) {
    // A Less error carries a 1-based `line`, a 0-based `column` and the `filename` it happened in.
    const line = num(member(error, "line"));
    const column = num(member(error, "column"));
    const where = member(error, "filename");
    throw new StyleError(
      text(member(error, "message"), String(error)),
      typeof where === "string" && where !== "input" ? where : file,
      line,
      column === null ? null : column + 1,
    );
  }
}

/**
 * Compiles `source` written in `lang` to plain CSS. `file` is where the source lives (the `.whip` file for a
 * `@style` section), so relative `@use` and `@import` resolve next to it. Plain CSS is returned unchanged.
 *
 * @example
 * ```ts
 * await preprocess("scss", ".a { .b { color: red } }", "/app/Card.whip", "/app"); // ".a .b {\n  color: red;\n}"
 * ```
 */
export async function preprocess(lang: StyleLang, source: string, file: string, root: string): Promise<string> {
  switch (lang) {
    case "css":
      return source;
    case "scss":
    case "sass":
      return runSass(lang, source, file, root);
    case "less":
      return runLess(source, file, root);
  }
}
