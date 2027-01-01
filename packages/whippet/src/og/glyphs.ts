/**
 * Which characters of an Open Graph image's text no font can draw (decision 0923). resvg draws a box for a
 * character missing from every font in `og.fonts`, silently, so the text is checked against the fonts' character
 * maps (the TrueType `cmap` table, formats 4 and 12) before it is drawn. Pure: bytes and text in, characters out.
 */

/** A function that says whether a font has a glyph for a code point. */
type Coverage = (codePoint: number) => boolean;

const NONE: Coverage = () => false;

function u16(bytes: DataView, at: number): number {
  return at + 2 <= bytes.byteLength ? bytes.getUint16(at) : 0;
}

function u32(bytes: DataView, at: number): number {
  return at + 4 <= bytes.byteLength ? bytes.getUint32(at) : 0;
}

/** The byte offset of the table `tag` in an sfnt font, or `null`. A collection (`ttcf`) is read at its first font. */
function tableOffset(view: DataView, tag: string): number | null {
  let base = 0;
  if (u32(view, 0) === 0x74746366) base = u32(view, 12);
  const count = u16(view, base + 4);
  for (let index = 0; index < count; index++) {
    const record = base + 12 + index * 16;
    const name = String.fromCharCode(
      view.getUint8(record),
      view.getUint8(record + 1),
      view.getUint8(record + 2),
      view.getUint8(record + 3),
    );
    if (name === tag) return u32(view, record + 8);
  }
  return null;
}

/** Format 4: segments of 16-bit code points, each mapped by a delta or through the glyph array. */
function format4(view: DataView, at: number): Coverage {
  const segments = u16(view, at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  return (code) => {
    if (code > 0xffff) return false;
    for (let index = 0; index < segments; index++) {
      if (code > u16(view, ends + index * 2)) continue;
      const start = u16(view, starts + index * 2);
      if (code < start) return false;
      const delta = u16(view, deltas + index * 2);
      const rangeAt = offsets + index * 2;
      const range = u16(view, rangeAt);
      if (range === 0) return ((code + delta) & 0xffff) !== 0;
      const glyph = u16(view, rangeAt + range + (code - start) * 2);
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
    }
    return false;
  };
}

/** Format 12: groups of consecutive code points, any plane. */
function format12(view: DataView, at: number): Coverage {
  const groups = u32(view, at + 12);
  return (code) => {
    for (let index = 0; index < groups; index++) {
      const group = at + 16 + index * 12;
      const start = u32(view, group);
      if (code < start || code > u32(view, group + 4)) continue;
      return u32(view, group + 8) + (code - start) !== 0;
    }
    return false;
  };
}

/**
 * Whether a font has a glyph for each code point, from its Unicode `cmap` subtables. A font whose character map
 * cannot be read covers nothing, so its characters are reported rather than silently assumed.
 *
 * @example
 * ```ts
 * const has = fontCoverage(await Bun.file("app/og/Inter.ttf").bytes());
 * has("A".codePointAt(0) ?? 0); // true
 * ```
 */
export function fontCoverage(font: Uint8Array): Coverage {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const cmap = tableOffset(view, "cmap");
  if (cmap === null) return NONE;
  const parts: Coverage[] = [];
  for (let index = 0; index < u16(view, cmap + 2); index++) {
    const record = cmap + 4 + index * 8;
    const platform = u16(view, record);
    const encoding = u16(view, record + 2);
    // Unicode (platform 0) and Windows Unicode BMP or full repertoire (platform 3, encodings 1 and 10).
    if (platform !== 0 && !(platform === 3 && (encoding === 1 || encoding === 10))) continue;
    const at = cmap + u32(view, record + 4);
    const format = u16(view, at);
    if (format === 4) parts.push(format4(view, at));
    else if (format === 12) parts.push(format12(view, at));
  }
  return (code) => parts.some((part) => part(code));
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text an SVG draws: the contents of its `<text>` elements, tags removed, entities decoded. */
export function svgText(svg: string): string {
  const texts = [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((match) => match[1] ?? "");
  return texts
    .join(" ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity: string, name: string) => {
      if (name.startsWith("#x") || name.startsWith("#X"))
        return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
      if (name.startsWith("#")) return String.fromCodePoint(Number(name.slice(1)));
      return ENTITIES[name] ?? entity;
    });
}

/**
 * The characters of `text` that none of `fonts` can draw, once each, in order of appearance. Spaces and control
 * characters are never reported; they draw nothing.
 *
 * @example
 * ```ts
 * missingGlyphs("Déjà vu", [fontCoverage(asciiOnly)]); // ["é", "à"]
 * ```
 */
export function missingGlyphs(text: string, fonts: readonly Coverage[]): string[] {
  const missing: string[] = [];
  for (const char of text) {
    if (/[\s\p{Cc}\p{Cf}]/u.test(char) || missing.includes(char)) continue;
    const code = char.codePointAt(0) ?? 0;
    if (!fonts.some((has) => has(code))) missing.push(char);
  }
  return missing;
}

/**
 * The warning for characters no font draws, naming each with its code point.
 *
 * @example
 * ```ts
 * glyphWarning("/fr/about", ["à"]);
 * // 'og: /fr/about: no font in og.fonts has "à" (U+00E0), so the image draws a box instead. ...'
 * ```
 */
export function glyphWarning(path: string, missing: readonly string[]): string {
  const list = missing
    .map((char) => `"${char}" (U+${(char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")})`)
    .join(", ");
  return (
    `og: ${path}: no font in og.fonts has ${list}, so the image draws a box instead. Add a font that has ` +
    `${missing.length === 1 ? "it" : "them"} to og.fonts; later fonts fill in for characters the first lacks.`
  );
}
