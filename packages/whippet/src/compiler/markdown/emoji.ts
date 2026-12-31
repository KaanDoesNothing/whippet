/**
 * `:shortcode:` emoji in Markdown (decision 0510), on with `markdown.emoji`. The text callback marks every
 * shortcode-shaped word; code blocks and code spans turn the marks back into the text as written; at the end each
 * mark becomes the emoji's accessible `<span>`, or the text as written plus a warning (WHIP6009) with the closest
 * name. Marks use control characters that Markdown never passes through from the source, like the raw HTML marks.
 */
import { emojiNames, findEmoji } from "../../emoji/index";
import { closest } from "../parse/suggest";
import { report, type MarkdownState } from "./state";

const OPEN = "\u0002";
const CLOSE = "\u0003";
// eslint-disable-next-line no-control-regex -- STX and ETX are the marks, see OPEN and CLOSE.
const MARKED = /\u0002([^\u0003]*)\u0003/g;
/** A shortcode: GitHub's (`smiley_cat`, `+1`, `-1`) or a camelCase name, not inside a word or a time (`10:30:45`). */
const SHORTCODE = /(?<![\w:]):([a-z0-9_+-]+|[a-z][A-Za-z0-9]*):(?![\w:])/g;

/**
 * Marks the shortcodes of a text node.
 *
 * @example
 * ```ts
 * markShortcodes("Nice :tada:"); // "Nice \u0002tada\u0003"
 * ```
 */
export function markShortcodes(text: string): string {
  return text.includes(":") ? text.replace(SHORTCODE, (_, name: string) => `${OPEN}${name}${CLOSE}`) : text;
}

/**
 * The marks turned back into the text as written, for code blocks and code spans.
 *
 * @example
 * ```ts
 * unmarkShortcodes("\u0002tada\u0003"); // ":tada:"
 * ```
 */
export function unmarkShortcodes(html: string): string {
  return html.includes(OPEN) ? html.replace(MARKED, (_, name: string) => `:${name}:`) : html;
}

/**
 * The marks turned into plain text, for heading ids and alt text: the character, or the text as written.
 *
 * @example
 * ```ts
 * plainShortcodes("\u0002tada\u0003 Done"); // "🎉 Done"
 * ```
 */
export function plainShortcodes(text: string): string {
  return text.includes(OPEN) ? text.replace(MARKED, (_, name: string) => findEmoji(name)?.char ?? `:${name}:`) : text;
}

/** Where to look for the next unknown shortcode of each name, so repeated ones point at their own place. */
export type ShortcodeCursor = Map<string, number>;

/**
 * The marks of finished HTML turned into accessible spans. An unknown name stays as written and, when it has a
 * letter, is reported as a warning at its place in the source.
 *
 * @example
 * ```ts
 * resolveShortcodes("\u0002tada\u0003", state, 0, new Map());
 * // '<span role="img" aria-label="party popper">🎉</span>'
 * ```
 */
export function resolveShortcodes(html: string, state: MarkdownState, from: number, cursor: ShortcodeCursor): string {
  if (!html.includes(OPEN)) return html;
  return html.replace(MARKED, (_, name: string) => {
    const found = findEmoji(name);
    if (found !== null) return found.html;
    const written = `:${name}:`;
    if (/[a-z]/i.test(name)) {
      const at = state.source.indexOf(written, cursor.get(name) ?? from);
      const start = at === -1 ? from : at;
      cursor.set(name, start + 1);
      const suggestion = closest(name, emojiNames());
      report(
        state,
        "WHIP6009",
        start,
        at === -1 ? start : start + written.length,
        `There is no emoji with the shortcode ${written}, so it stays as written.`,
        suggestion === null
          ? "Use a GitHub shortcode such as :tada: or a name such as :partyPopper:."
          : `Did you mean :${suggestion}:?`,
        "warning",
      );
    }
    return written;
  });
}
