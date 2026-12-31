/**
 * Build-time syntax highlighting with Shiki, so the site ships highlighted HTML and no highlighter.
 * `.whip` uses the TextMate grammar from `packages/vscode-whippet`, the same file the editor extension
 * contributes, so the site and the editor color templates the same way (decision 0080). The same function
 * highlights the code samples and, as `markdown.highlight` in `whippet.config.ts`, the code fences of the
 * Markdown pages (decision 0281).
 */
import { createHighlighter } from "shiki";
import grammar from "vscode-whippet/syntaxes/whip.tmLanguage.json";

/** Highlights `source` as `lang`. */
export type Highlight = (source: string, lang: string) => string;

/** The grammar embeds TypeScript and, inside `@style`, CSS and its preprocessors; Shiki needs them loaded. */
const EMBEDDED = ["typescript", "css", "scss", "sass", "less"];

/**
 * Short names a Markdown fence may use, mapped to the names the site's stylesheet labels (`data-lang`), so a
 * ```` ```ts ```` fence and a `.ts` sample get the same "TypeScript" strip.
 */
const ALIASES: Readonly<Record<string, string>> = {
  ts: "typescript",
  sh: "bash",
  shell: "bash",
  md: "markdown",
  whippet: "whip",
  // The design records write templates as `pug` fences, the closest language most Markdown viewers know.
  pug: "whip",
  txt: "text",
};

/**
 * Loads the themes and grammars once and returns a highlighter for the whole build.
 *
 * @example
 * const highlight = await createHighlight();
 * highlight("h1 Hello {name}", "whip"); // '<div class="code" data-lang="whip"><pre class="shiki ...'
 */
export async function createHighlight(): Promise<Highlight> {
  const highlighter = await createHighlighter({
    themes: ["github-light-default", "github-dark-default"],
    // Markdown for the .md error samples; it highlights its YAML frontmatter with the yaml grammar.
    // Pug, Vue and PHP for the "Coming from" pages. Real Pug is fenced as `jade`, because `pug` means Whippet here. SQL for migrations.
    langs: [grammar, ...EMBEDDED, "html", "bash", "toml", "json", "markdown", "yaml", "pug", "vue", "php", "sql"],
  });
  return (source, given) => {
    const lang = ALIASES[given] ?? given;
    const html = highlighter.codeToHtml(source.replace(/\n$/, ""), {
      lang,
      themes: { light: "github-light-default", dark: "github-dark-default" },
    });
    // The wrapper carries the language for the copy button and for the Markdown copy of the page.
    return `<div class="code" data-lang="${lang}">${html}</div>`;
  };
}

let shared: Promise<Highlight> | null = null;

/**
 * One highlighter per process, shared by the config and the samples: loading Shiki's grammars takes a while.
 *
 * @example
 * const highlight = await sharedHighlight();
 */
export function sharedHighlight(): Promise<Highlight> {
  shared ??= createHighlight();
  return shared;
}
