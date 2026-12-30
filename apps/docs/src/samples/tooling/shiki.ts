import { createHighlighter } from "shiki";
import whip from "vscode-whippet/syntaxes/whip.tmLanguage.json";

// The grammar embeds TypeScript, and CSS and its preprocessors inside @style.
const highlighter = await createHighlighter({
  themes: ["github-dark-default"],
  langs: [whip, "typescript", "css", "scss", "sass", "less"],
});

const html = highlighter.codeToHtml("h1 Hello {name}", { lang: "whip", theme: "github-dark-default" });
