/**
 * Build-time syntax highlighting with Shiki, so the site ships highlighted HTML and no highlighter.
 * `.whip` uses the TextMate grammar from `packages/vscode-whippet`, the same file the editor extension
 * contributes, so the site and the editor color templates the same way (decision 0080).
 */
import { createHighlighter } from "shiki";
import grammar from "vscode-whippet/syntaxes/whip.tmLanguage.json";

/** Highlights `source` as `lang`. */
export type Highlight = (source: string, lang: string) => string;

/** The grammar embeds TypeScript and, inside `@style`, CSS and its preprocessors; Shiki needs them loaded. */
const EMBEDDED = ["typescript", "css", "scss", "sass", "less"];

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
    langs: [grammar, ...EMBEDDED, "html", "bash", "toml", "json", "markdown", "yaml"],
  });
  return (source, lang) => {
    const html = highlighter.codeToHtml(source.replace(/\n$/, ""), {
      lang,
      themes: { light: "github-light-default", dark: "github-dark-default" },
    });
    // The wrapper carries the language for the copy button and for the Markdown copy of the page.
    return `<div class="code" data-lang="${lang}">${html}</div>`;
  };
}
