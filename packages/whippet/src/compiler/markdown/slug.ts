/**
 * Heading ids, made the way GitHub makes them so links people already wrote keep working: lower case, spaces
 * become `-`, punctuation is dropped, and a repeated heading gets `-1`, `-2` and so on (decision 0142).
 */

/**
 * The id for a heading's text, without deduplication.
 *
 * @example
 * ```ts
 * slugify("Hello, World!"); // "hello-world"
 * slugify("Ünïcode café"); // "ünïcode-café"
 * ```
 */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
    .replace(/ /g, "-");
}

/**
 * Returns a function giving each heading a unique id within one document. A heading with no letters or digits
 * gets `section`.
 *
 * @example
 * ```ts
 * const slug = createSlugger();
 * slug("Usage"); // "usage"
 * slug("Usage"); // "usage-1"
 * ```
 */
export function createSlugger(): (text: string) => string {
  const used = new Set<string>();
  return (text) => {
    const base = slugify(text) || "section";
    let id = base;
    for (let n = 1; used.has(id); n++) id = `${base}-${String(n)}`;
    used.add(id);
    return id;
  };
}
