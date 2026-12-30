/**
 * Tokenizes `.whip` source with the package's grammar through Shiki, which runs the same TextMate engine
 * (vscode-textmate with Oniguruma) as VS Code. Tests assert on scopes rather than colors, so a theme change
 * never breaks them.
 */
import { createHighlighter } from "shiki";
import grammar from "../syntaxes/whip.tmLanguage.json";

/** One token: its text and its scopes, outermost first (always starting with `source.whip`). */
export interface Token {
  readonly text: string;
  readonly scopes: readonly string[];
}

/** Tokens of one source line. */
export interface Line {
  readonly text: string;
  readonly tokens: readonly Token[];
}

const highlighter = await createHighlighter({
  themes: [],
  langs: [grammar, "typescript", "css", "scss", "sass", "less"],
});
const whip = highlighter.getLanguage("whip");

/**
 * Tokenizes every line, carrying the grammar state across lines as an editor does.
 *
 * @example
 * const [line] = tokenize("h1 Hello");
 * line?.tokens[0]?.scopes; // ["source.whip", "meta.tag.whip", "entity.name.tag.whip"]
 */
export function tokenize(source: string): Line[] {
  let state: Parameters<typeof whip.tokenizeLine>[1] = null;
  return source.split(/\r?\n/).map((text) => {
    const result = whip.tokenizeLine(text, state);
    state = result.ruleStack;
    const tokens = result.tokens.map((token) => ({
      text: text.slice(token.startIndex, token.endIndex),
      scopes: token.scopes,
    }));
    return { text, tokens };
  });
}

/**
 * The scopes of the first token whose text is exactly `text` on line `line` (0-based), or `undefined`.
 * Tokens split at scope changes, so `text` must be one whole token.
 *
 * @example
 * scopesOf(tokenize("p.lead Hi"), 0, ".lead"); // [..., "entity.other.attribute-name.class.whip"]
 */
export function scopesOf(lines: readonly Line[], line: number, text: string): readonly string[] | undefined {
  return lines[line]?.tokens.find((token) => token.text === text)?.scopes;
}
