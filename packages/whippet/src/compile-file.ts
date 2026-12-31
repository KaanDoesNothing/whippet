/**
 * Compiles one `.whip` or `.md` file from disk the way every loader does: the Bun plugin (decision 0031) and the
 * Vite plugin (decision 0470) both call these, so a template compiles to the same module whichever tool loads it.
 * The pure compiler stays free of the file system; auto-imports, the config's highlighter and the style
 * preprocessors are applied here.
 */
import { injectAutoImports, restoreDevComments, restoreDiagnostic } from "./auto-imports/inject";
import { projectAutoImports } from "./auto-imports/manifest";
import { compile, compileMarkdown, type Diagnostic } from "./compiler/index";
import { templateEmoji } from "./emoji/loader";
import { templateIcons } from "./icons/loader";
import { allowHtmlFor, type ProjectSettings } from "./settings";
import { componentCss } from "./styles/compile";

/**
 * A compiled template or Markdown file.
 *
 * @example
 * ```ts
 * const file: CompiledFile = { code, client: "", css: null, diagnostics: [], source: text, input: text };
 * ```
 */
export interface CompiledFile {
  /** The server module, TypeScript (decision 0020). Meaningless when {@link diagnostics} has an error. */
  readonly code: string;
  /** The browser half of a component with client code (decision 0260), or `""`. */
  readonly client: string;
  /** The component's compiled CSS, or `null`. */
  readonly css: string | null;
  /** Every diagnostic, positioned in the file as written, in source order. */
  readonly diagnostics: readonly Diagnostic[];
  /** The file as written, for code frames. */
  readonly source: string;
  /** What the compiler read: the file with any auto-imports put before it (decision 0446). */
  readonly input: string;
}

/**
 * Options of {@link compileTemplateFile} and {@link compileMarkdownFile}.
 *
 * @example
 * ```ts
 * const options: CompileFileOptions = { root, filename: "app/pages/index.whip", dev: true, settings: () => read() };
 * ```
 */
export interface CompileFileOptions {
  /** The project root. */
  readonly root: string;
  /** Project-relative path with posix separators; the component id is this without its extension. */
  readonly filename: string;
  /** Development output: readable code and source comments. */
  readonly dev: boolean;
  /** The project's Markdown and content settings, read only when the file needs them. */
  readonly settings: () => Promise<ProjectSettings>;
}

/**
 * Compiles the template at `path`, whose text is `written`.
 *
 * @example
 * ```ts
 * const file = await compileTemplateFile("/app/pages/index.whip", await Bun.file(path).text(), options);
 * if (file.diagnostics.some((d) => d.severity === "error")) throw new Error("does not compile");
 * ```
 */
export async function compileTemplateFile(
  path: string,
  written: string,
  options: CompileFileOptions,
): Promise<CompiledFile> {
  const { root, filename, dev } = options;
  const id = filename.replace(/\.whip$/, "");
  // Opt-in auto-imports (decision 0446): `@import` lines go before the file here, outside the pure compiler,
  // and every position is moved back below, so errors point at the file as written.
  const autoImports = await projectAutoImports(root);
  const injection = autoImports === null ? null : injectAutoImports(written, path, filename, autoImports);
  const source = injection?.source ?? written;
  // Only a template with a `@markdown` block needs the highlighter from the config.
  const highlight = source.includes("@markdown") ? (await options.settings()).markdown.highlight : undefined;
  // Sass, Less and PostCSS run here, so the compiler stays pure (decision 0153).
  const style = await componentCss(source, path, filename, root);
  const result = compile(source, {
    filename,
    id,
    dev,
    ...(highlight === undefined ? {} : { markdown: { highlight } }),
    ...(style.css === undefined ? {} : { css: style.css }),
  });
  // `Icon(name="set:icon")` is checked and its SVG put into the module here (decision 0463).
  const icons = templateIcons(source, filename, root);
  // `emoji.name` is looked up here, like icons, so a misspelled name stops the build (decision 0510).
  const emoji = templateEmoji(source, filename);
  const compiled = injection === null ? result.code : restoreDevComments(result.code, filename, injection.lines);
  const code = compiled + icons.code;
  const diagnostics = [...result.diagnostics, ...style.diagnostics, ...icons.diagnostics, ...emoji]
    .map((diagnostic) => (injection === null ? diagnostic : restoreDiagnostic(diagnostic, injection)))
    .sort((a, b) => a.span.start.offset - b.span.start.offset);
  const client = "client" in result && typeof result.client === "string" ? result.client : "";
  return { code, client, css: result.css ?? null, diagnostics, source: written, input: source };
}

/**
 * Compiles the Markdown file at `path`, whose text is `source` (decisions 0140 and 0160).
 *
 * @example
 * ```ts
 * const file = await compileMarkdownFile("/app/content/hello.md", text, options);
 * ```
 */
export async function compileMarkdownFile(
  path: string,
  source: string,
  options: CompileFileOptions,
): Promise<CompiledFile> {
  const { root, filename } = options;
  const current = await options.settings();
  const { highlight } = current.markdown;
  const { code, diagnostics } = compileMarkdown(source, {
    filename,
    id: filename.replace(/\.md$/, ""),
    allowHtml: allowHtmlFor(path, root, current),
    emoji: current.markdown.emoji === true,
    ...(highlight === undefined ? {} : { highlight }),
  });
  return { code, client: "", css: null, diagnostics, source, input: source };
}
