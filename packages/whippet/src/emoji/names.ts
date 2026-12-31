/**
 * How emoji get their names (decision 0510). The data generator and the tests share these rules, so the typed
 * names in `data.ts` and the names Markdown accepts are made the same way.
 */

/**
 * The camelCase name for a GitHub shortcode or a Unicode description, or `null` when the result would not be an
 * identifier (shortcodes such as `+1` and `100` start with a digit). Accents are dropped, so `piñata` is `pinata`.
 *
 * @example
 * ```ts
 * camelName("thumbs up"); // "thumbsUp"
 * camelName("smiley_cat"); // "smileyCat"
 * camelName("flag: United States"); // "flagUnitedStates"
 * camelName("+1"); // null
 * ```
 */
export function camelName(text: string): string | null {
  const words = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "");
  const name = words
    .map((word, i) => (i === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()))
    .join("");
  return /^[a-z][A-Za-z0-9]*$/.test(name) ? name : null;
}

/** One emoji of the source data: the character, its Unicode description and its GitHub shortcodes. */
export interface EmojiSource {
  readonly emoji: string;
  readonly description: string;
  readonly aliases: readonly string[];
}

/** One generated row: the character, its label, its shortcodes and its camelCase names. */
export type EmojiRow = readonly [char: string, label: string, shortcodes: string, names: string];

/**
 * The rows of the generated table. Every shortcode's camelCase form is a name first; then each description's,
 * unless an earlier emoji took it. A name therefore always means one emoji, and a shortcode keeps its own emoji.
 *
 * @example
 * ```ts
 * emojiRows([{ emoji: "😂", description: "face with tears of joy", aliases: ["joy"] }]);
 * // [["😂", "face with tears of joy", "joy", "joy faceWithTearsOfJoy"]]
 * ```
 */
export function emojiRows(sources: readonly EmojiSource[]): EmojiRow[] {
  const taken = new Set<string>();
  const names = sources.map(() => [] as string[]);
  const claim = (index: number, text: string): void => {
    const name = camelName(text);
    if (name === null || taken.has(name)) return;
    taken.add(name);
    names[index]?.push(name);
  };
  sources.forEach((source, i) => {
    for (const alias of source.aliases) claim(i, alias);
  });
  sources.forEach((source, i) => {
    claim(i, source.description);
  });
  return sources.map((source, i) => [
    source.emoji,
    source.description,
    source.aliases.join(" "),
    (names[i] ?? []).join(" "),
  ]);
}
