/**
 * `whippet-lang/emoji` (decisions 0015 and 0510): a typed `emoji` object, `{emoji.joy}` in a template. Each value
 * renders as the character in `<span role="img" aria-label="…">` in text, so screen readers read its name, and as
 * the bare character everywhere else (attributes, strings, JSON). The table is generated from a pinned emoji list
 * and stays on the server: the browser receives HTML, never the table.
 */
import { ROWS, type EmojiName } from "./data";

export type { EmojiName } from "./data";

/** The key under which a value carries its own HTML for text positions; `escape()` uses it (decision 0510). */
const OWN_HTML = Symbol.for("whippet.html");

/**
 * One emoji: its character, its label (the Unicode description) and its first GitHub shortcode. It turns into the
 * character in strings and JSON, and into an accessible `<span>` in template text.
 *
 * @example
 * ```ts
 * const party: Emoji = emoji.partyPopper;
 * `${party} Done`; // "🎉 Done"
 * ```
 */
export interface Emoji {
  readonly char: string;
  readonly label: string;
  /** The GitHub shortcode, `:joy:` without the colons, or the camelCase name when it has none. */
  readonly shortcode: string;
  /** The accessible markup the template writes: `<span role="img" aria-label="label">char</span>`. */
  readonly html: string;
  toString(): string;
  toJSON(): string;
}

/**
 * The accessible markup of an emoji: the character with `role="img"` and its label, so screen readers say a name
 * rather than a code point, the same way everywhere (templates and Markdown).
 *
 * @example
 * ```ts
 * emojiHtml("😂", "face with tears of joy");
 * // '<span role="img" aria-label="face with tears of joy">😂</span>'
 * ```
 */
export function emojiHtml(char: string, label: string): string {
  return `<span role="img" aria-label="${escapeHtml(label)}">${escapeHtml(char)}</span>`;
}

const SPECIAL: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** The server's five replacements, without `Bun.escapeHTML`: the Markdown compiler also runs in the editor. */
function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => SPECIAL[char] ?? char);
}

function makeEmoji(char: string, label: string, shortcode: string): Emoji {
  const html = emojiHtml(char, label);
  const value: Emoji = {
    char,
    label,
    shortcode,
    html,
    toString: () => char,
    toJSON: () => char,
  };
  Object.defineProperty(value, OWN_HTML, { value: html });
  return Object.freeze(value);
}

const byName = new Map<string, Emoji>();
const byShortcode = new Map<string, Emoji>();
for (const [char, label, shortcodes, names] of ROWS) {
  const aliases = shortcodes.split(" ").filter((code) => code !== "");
  const camel = names.split(" ").filter((name) => name !== "");
  const value = makeEmoji(char, label, aliases[0] ?? camel[0] ?? label);
  for (const name of camel) byName.set(name, value);
  for (const code of aliases) if (!byShortcode.has(code)) byShortcode.set(code, value);
}

/**
 * Every emoji by camelCase name: the GitHub shortcode (`joy`, `thumbsup`, `smileyCat`) and the Unicode
 * description (`faceWithTearsOfJoy`, `thumbsUp`, `flagUnitedStates`). A misspelled name is a type error in
 * `whippet check` and a compile error (WHIP3022) with the closest name.
 *
 * @example
 * ```whip
 * @import { emoji } from "whippet-lang/emoji"
 *
 * p {emoji.partyPopper} Saved
 * ```
 */
// Every key of `EmojiName` is set by the loop above from the same generated rows (tested).
export const emoji = Object.freeze(Object.fromEntries(byName)) as Readonly<Record<EmojiName, Emoji>>;

/**
 * The emoji for a Markdown shortcode (`joy`, `+1`, `smiley_cat`) or a camelCase name, or `null`.
 *
 * @example
 * ```ts
 * findEmoji("+1")?.char; // "👍"
 * findEmoji("thumbsUp")?.char; // "👍"
 * ```
 */
export function findEmoji(name: string): Emoji | null {
  return byShortcode.get(name) ?? byName.get(name) ?? null;
}

/**
 * Every camelCase name and shortcode, for suggestions.
 *
 * @example
 * ```ts
 * emojiNames().includes("joy"); // true
 * ```
 */
export function emojiNames(): readonly string[] {
  return [...new Set([...byName.keys(), ...byShortcode.keys()])];
}
