/**
 * The loader's part of styles (decisions 0150 and 0153): runs Sass, Less and PostCSS for a `@style` section and
 * for imported stylesheet files. The compiler stays pure; it receives the plain CSS and scopes it.
 */
import { relative, sep } from "node:path";
import type { Diagnostic } from "../compiler/diagnostics";
import { findInterpolations, parse, scopeCss, styleHeader, styleSpan } from "../compiler/index";
import { MissingPackageError } from "./packages";
import { projectPostcss } from "./postcss";
import { StyleError, langOf, preprocess } from "./preprocess";

/** What the loader passes on to `compile()`: the preprocessed CSS, and problems found while making it. */
export interface ComponentCss {
  /** Plain CSS for `CompileOptions.css`, or `undefined` when the compiler can use the section as written. */
  readonly css?: string;
  readonly diagnostics: readonly Diagnostic[];
}

const HAS_STYLE = /^@style\b/m;

/**
 * Preprocesses the `@style` section of a `.whip` file. `path` is the file on disk; `filename` is the name used in
 * diagnostics. Problems become WHIP3006 (the tool's error, at its line) or WHIP3007 (a missing package).
 *
 * @example
 * ```ts
 * const style = await componentCss(source, "/app/Card.whip", "app/Card.whip", "/app");
 * compile(source, { filename, id, ...(style.css === undefined ? {} : { css: style.css }) });
 * ```
 */
export async function componentCss(
  source: string,
  path: string,
  filename: string,
  root: string,
): Promise<ComponentCss> {
  if (!HAS_STYLE.test(source)) return { diagnostics: [] };
  const style = parse(source, filename).file.style;
  if (style === null) return { diagnostics: [] };
  // Interpolation is WHIP4002 from the compiler; a preprocessor would only add a confusing second error.
  if (findInterpolations(style.source.code).length > 0) return { css: "", diagnostics: [] };
  try {
    const postcss = await projectPostcss(root);
    if (style.lang === "css" && postcss === null) return { diagnostics: [] };
    const css = await preprocess(style.lang, style.source.code, path, root);
    return { css: postcss === null ? css : await postcss(css, path), diagnostics: [] };
  } catch (error) {
    const header = styleHeader(source, style);
    if (error instanceof MissingPackageError) {
      const diagnostic: Diagnostic = {
        code: "WHIP3007",
        severity: "error",
        message: error.message,
        span: header,
        suggestion: `Install it with \`bun add -d ${error.packageName}\`, or write the section as plain CSS.`,
      };
      return { css: "", diagnostics: [diagnostic] };
    }
    if (!(error instanceof StyleError)) throw error;
    const elsewhere = error.file !== null && error.file !== path ? error.file : null;
    const span =
      elsewhere === null && error.line !== null ? styleSpan(source, style, error.line, error.column ?? 1) : header;
    const where = elsewhere === null ? "" : ` (in ${posix(relative(root, elsewhere))}:${String(error.line ?? 1)})`;
    const diagnostic: Diagnostic = { code: "WHIP3006", severity: "error", message: error.message + where, span };
    return { css: "", diagnostics: [diagnostic] };
  }
}

const posix = (path: string): string => path.split(sep).join("/");

/**
 * Compiles an imported stylesheet file (`.css`, `.scss`, `.sass` or `.less`) to plain CSS. Errors throw with the
 * file, line and column in the message.
 *
 * @example
 * ```ts
 * const css = await compileStylesheet("/app/app/theme.scss", "/app");
 * ```
 */
export async function compileStylesheet(path: string, root: string): Promise<string> {
  const name = posix(relative(root, path));
  const source = await Bun.file(path).text();
  try {
    const lang = langOf(path) ?? "css";
    const css = await preprocess(lang, source, path, root);
    const postcss = await projectPostcss(root);
    const out = postcss === null ? css : await postcss(css, path);
    const checked = scopeCss(out, null);
    const first = checked.problems[0];
    if (first !== undefined) {
      const before = out.slice(0, first.start);
      const line = before.split("\n").length;
      throw new StyleError(
        first.message,
        lang === "css" && postcss === null ? path : null,
        line,
        first.start - before.lastIndexOf("\n"),
      );
    }
    return checked.css.trim();
  } catch (error) {
    if (error instanceof StyleError) {
      const at = error.file === null ? name : posix(relative(root, error.file));
      const position = error.line === null ? "" : `:${String(error.line)}:${String(error.column ?? 1)}`;
      throw new Error(`Cannot compile ${name}: ${at}${position}: ${error.message}`, { cause: error });
    }
    throw error;
  }
}
