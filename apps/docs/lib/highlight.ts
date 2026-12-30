/**
 * Build-time syntax highlighting with Shiki, so the site ships highlighted HTML and no highlighter.
 * `.whip` uses the small TextMate grammar next to this file; it is approximate on purpose until the
 * real grammar arrives with the VS Code extension in milestone 6.
 */
import { createHighlighter } from "shiki";
import grammar from "./whip.tmLanguage.json";

/** Highlights `source` as `lang`. */
export type Highlight = (source: string, lang: string) => string;

export async function createHighlight(): Promise<Highlight> {
  const highlighter = await createHighlighter({
    themes: ["github-light-default", "github-dark-default"],
    langs: [grammar, "typescript", "html", "bash", "toml"],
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
