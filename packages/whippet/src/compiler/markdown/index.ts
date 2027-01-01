/**
 * The Markdown compiler: a `.md` file in, a component module out (decision 0140). Pure apart from calling
 * Bun's built-in Markdown and YAML parsers; it reads no files.
 *
 * The steps are: frontmatter, then `::Name` directives, then Markdown rendering, then code generation.
 * Generation runs only when there are no errors, as for `.whip` files.
 */
// A cycle with ../index, which re-exports this module; componentName is only called at compile time.
import { componentName } from "../index";
import type { Diagnostic } from "../diagnostics";
import { lex } from "../lexer";
import { scanBody } from "./directives";
import { readFrontmatter } from "./frontmatter";
import { generateMarkdown } from "./codegen";
import { literal, LiteralError } from "./literal";
import { renderBody, type Highlight, type MarkdownHeading } from "./render";
import { createSlugger } from "./slug";
import { report, type MarkdownState } from "./state";

export type { Highlight, MarkdownHeading } from "./render";
export { slugify } from "./slug";

/**
 * Options for {@link compileMarkdown}.
 *
 * @example
 * ```ts
 * const options: MarkdownOptions = { filename: "content/blog/hello.md", id: "blog/hello", emoji: true };
 * const { code, headings } = compileMarkdown(source, options);
 * ```
 */
export interface MarkdownOptions {
  /** Path shown in diagnostics, for example `content/blog/hello.md`. */
  readonly filename: string;
  /** Stable component id, the project-relative path without extension. */
  readonly id: string;
  /**
   * Highlights fenced code blocks that name a language, at compile time. Returns HTML, inserted as is.
   * Without it, code is escaped into `<pre><code class="language-x">`.
   */
  readonly highlight?: Highlight;
  /**
   * Passes raw HTML in the Markdown through unescaped. Off by default: raw HTML is shown as text. Only enable it
   * for Markdown you wrote yourself, never for Markdown from users.
   */
  readonly allowHtml?: boolean;
  /** Turns `:shortcode:` into accessible emoji (decision 0510). Off by default. */
  readonly emoji?: boolean;
}

/**
 * Result of {@link compileMarkdown}.
 *
 * @example
 * ```ts
 * const result: MarkdownResult = compileMarkdown("# Hello\n\nWorld", { filename: "hello.md", id: "hello" });
 * result.headings[0]?.text; // "Hello"
 * ```
 */
export interface MarkdownResult {
  /** An ES module in TypeScript, like a compiled `.whip` file. Empty when any error occurred. */
  readonly code: string;
  readonly diagnostics: readonly Diagnostic[];
  /** The YAML frontmatter, without its `imports` key. */
  readonly frontmatter: Readonly<Record<string, unknown>>;
  /** Every heading in document order, with its id. */
  readonly headings: readonly MarkdownHeading[];
  /** Words of prose, not counting code blocks, for reading time. */
  readonly words: number;
}

/**
 * Compiles one `.md` file to a component module whose default export renders the page and whose named
 * exports are `frontmatter`, `headings` and `words`.
 *
 * @example
 * ```ts
 * const source = "---\ntitle: Hello\nimports:\n  Callout: ./Callout.whip\n---\n# Hello\n\n::Callout(tone=\"info\")\n  Hi!\n";
 * const { code, frontmatter, headings } = compileMarkdown(source, { filename: "hello.md", id: "content/hello" });
 * // frontmatter: { title: "Hello" }; headings: [{ depth: 1, text: "Hello", id: "hello" }]
 * ```
 */
export function compileMarkdown(source: string, options: MarkdownOptions): MarkdownResult {
  const state: MarkdownState = {
    source,
    filename: options.filename,
    lines: lex(source).lines,
    diagnostics: [],
  };
  const { data, imports, bodyLine } = readFrontmatter(state);
  const bodyOffset = state.lines[bodyLine]?.start ?? source.length;
  let frontmatter = "{}";
  try {
    frontmatter = literal(data);
  } catch (error) {
    // Only YAML aliases can make a value `literal` refuses; it throws nothing else.
    const reason = error instanceof LiteralError ? error.message : String(error);
    report(state, "WHIP6001", 0, state.lines[0]?.end ?? 0, `The frontmatter cannot be compiled: ${reason}.`);
  }
  const scanned = scanBody(
    state,
    bodyLine,
    imports.map((entry) => entry.name),
  );
  const rendered = renderBody(state, scanned, {
    highlight: options.highlight ?? null,
    allowHtml: options.allowHtml ?? false,
    emoji: options.emoji ?? false,
    bodyOffset,
    slug: createSlugger(),
  });
  const diagnostics = [...state.diagnostics].sort((a, b) => a.span.start.offset - b.span.start.offset);
  const result = { diagnostics, frontmatter: data, headings: rendered.headings, words: Math.max(0, rendered.words) };
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) return { code: "", ...result };
  const code = generateMarkdown({
    name: componentName(options.filename),
    id: options.id,
    filename: options.filename,
    imports,
    frontmatter,
    headings: rendered.headings,
    words: result.words,
    parts: rendered.parts,
  });
  return { code, ...result };
}
