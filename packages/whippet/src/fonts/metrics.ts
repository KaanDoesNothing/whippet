/**
 * Font metrics for fallback faces (decision 0462). While a web font loads, the browser shows a local font; when the
 * two differ in width and line height, text jumps as the web font arrives. An `@font-face` for the local font with
 * `size-adjust` and `ascent-`, `descent-` and `line-gap-override` makes it take the web font's room. The numbers come
 * from the font's own `head`, `hhea` and `OS/2` tables, read here from WOFF2, WOFF or a plain TrueType or OpenType
 * file without a dependency: WOFF2 is Brotli and WOFF is zlib, both in `node:zlib`.
 */
import { brotliDecompressSync, inflateSync } from "node:zlib";

/**
 * The metrics the fallback needs, in font units.
 *
 * @example
 * ```ts
 * const inter: FontMetrics = { unitsPerEm: 2048, ascent: 1984, descent: -494, lineGap: 0, averageWidth: 1172 };
 * ```
 */
export interface FontMetrics {
  readonly unitsPerEm: number;
  readonly ascent: number;
  readonly descent: number;
  readonly lineGap: number;
  /**
   * The average advance width of lowercase Latin text: the letters and the space weighted by how often they occur
   * in English, as `OS/2` version 2 defined `xAvgCharWidth`. Newer fonts store an average over every glyph there,
   * which says little about text, so it is computed from `cmap` and `hmtx` when they can be read.
   */
  readonly averageWidth: number;
}

/** The local fonts the fallbacks use, with their metrics (from the fonts shipped with Windows and macOS). */
const LOCAL: Readonly<
  Record<"sans-serif" | "serif" | "monospace", { readonly local: string; readonly metrics: FontMetrics }>
> = {
  "sans-serif": {
    local: "Arial",
    metrics: { unitsPerEm: 2048, ascent: 1854, descent: -434, lineGap: 67, averageWidth: 904 },
  },
  serif: {
    local: "Times New Roman",
    metrics: { unitsPerEm: 2048, ascent: 1825, descent: -443, lineGap: 87, averageWidth: 821 },
  },
  monospace: {
    local: "Courier New",
    metrics: { unitsPerEm: 2048, ascent: 1705, descent: -615, lineGap: 0, averageWidth: 1229 },
  },
};

/** WOFF2 names its common tables by index (WOFF2 specification, 5.1, "Known Table Tags"). */
const KNOWN_TAGS =
  "cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT " +
  "VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar " +
  "fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill";

function knownTag(index: number): string {
  return KNOWN_TAGS.slice(index * 5, index * 5 + 4);
}

const tagAt = (view: DataView, at: number): string =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

/** The tables of a plain TrueType or OpenType file, by tag. */
function sfntTables(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const entry = 12 + i * 16;
    const offset = view.getUint32(entry + 8);
    tables.set(tagAt(view, entry), bytes.subarray(offset, offset + view.getUint32(entry + 12)));
  }
  return tables;
}

/** The tables of a WOFF file: each one zlib-compressed unless it would not shrink. */
function woffTables(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(12);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const entry = 44 + i * 20;
    const offset = view.getUint32(entry + 4);
    const compressed = view.getUint32(entry + 8);
    const length = view.getUint32(entry + 12);
    const data = bytes.subarray(offset, offset + compressed);
    tables.set(tagAt(view, entry), compressed === length ? data : new Uint8Array(inflateSync(data)));
  }
  return tables;
}

/** A WOFF2 `UIntBase128`: seven bits per byte, high bit set on every byte but the last. */
function base128(view: DataView, at: number): { readonly value: number; readonly next: number } {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    const byte = view.getUint8(at + i);
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return { value, next: at + i + 1 };
  }
  throw new Error("a WOFF2 table length is longer than five bytes");
}

/**
 * The tables of a WOFF2 file. All tables share one Brotli stream, in directory order; `glyf`, `loca` and `hmtx`
 * may be stored transformed, but the tables read here never are.
 */
function woff2Tables(bytes: Uint8Array, transformedTags: Set<string>): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tagAt(view, 4) === "ttcf") throw new Error("font collections are not supported");
  const count = view.getUint16(12);
  const compressedLength = view.getUint32(20);
  let at = 48;
  const entries: { readonly tag: string; readonly length: number }[] = [];
  for (let i = 0; i < count; i++) {
    const flags = view.getUint8(at);
    at += 1;
    let tag = knownTag(flags & 0x3f);
    if ((flags & 0x3f) === 63) {
      tag = tagAt(view, at);
      at += 4;
    }
    const original = base128(view, at);
    at = original.next;
    const version = flags >> 6;
    // For glyf and loca, version 0 is the transformed form; for every other table, any version but 0 is.
    const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
    let length = original.value;
    if (transformed) {
      const stored = base128(view, at);
      at = stored.next;
      length = stored.value;
      transformedTags.add(tag);
    }
    entries.push({ tag, length });
  }
  const data = new Uint8Array(brotliDecompressSync(bytes.subarray(at, at + compressedLength)));
  const tables = new Map<string, Uint8Array>();
  let offset = 0;
  for (const entry of entries) {
    tables.set(entry.tag, data.subarray(offset, offset + entry.length));
    offset += entry.length;
  }
  return tables;
}

function table(tables: Map<string, Uint8Array>, tag: string, size: number): DataView {
  const found = tables.get(tag);
  if (found === undefined || found.byteLength < size) throw new Error(`the font has no complete ${tag.trim()} table`);
  return new DataView(found.buffer, found.byteOffset, found.byteLength);
}

/**
 * Reads the metrics of a WOFF2, WOFF, TrueType or OpenType font. Throws an `Error` saying what is missing for any
 * other file.
 *
 * @example
 * ```ts
 * fontMetrics(await Bun.file("inter-400.woff2").bytes()).unitsPerEm; // 2048
 * ```
 */
export function fontMetrics(bytes: Uint8Array): FontMetrics {
  if (bytes.byteLength < 12) throw new Error("the file is too short to be a font");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = tagAt(view, 0);
  const transformed = new Set<string>();
  const tables =
    signature === "wOF2"
      ? woff2Tables(bytes, transformed)
      : signature === "wOFF"
        ? woffTables(bytes)
        : signature === "OTTO" || signature === "true" || view.getUint32(0) === 0x00010000
          ? sfntTables(bytes)
          : null;
  if (tables === null) throw new Error("the file is not a WOFF2, WOFF, TrueType or OpenType font");
  const head = table(tables, "head", 20);
  const hhea = table(tables, "hhea", 36);
  const os2 = table(tables, "OS/2", 4);
  return {
    unitsPerEm: head.getUint16(18),
    ascent: hhea.getInt16(4),
    descent: hhea.getInt16(6),
    lineGap: hhea.getInt16(8),
    averageWidth: textWidth(tables, hhea, transformed.has("hmtx")) ?? os2.getInt16(2),
  };
}

/** How often each lowercase letter and the space occur in English, per 1000 characters (`OS/2` version 2). */
const WEIGHTS: Readonly<Record<string, number>> = {
  a: 64,
  b: 14,
  c: 27,
  d: 35,
  e: 100,
  f: 20,
  g: 14,
  h: 42,
  i: 63,
  j: 3,
  k: 6,
  l: 35,
  m: 20,
  n: 56,
  o: 56,
  p: 17,
  q: 4,
  r: 49,
  s: 56,
  t: 71,
  u: 31,
  v: 10,
  w: 18,
  x: 3,
  y: 18,
  z: 2,
  " ": 166,
};

/** The glyph of a character from a format 4 `cmap` subtable (Windows Unicode BMP), or `null`. */
function glyphOf(cmap: DataView, code: number): number | null {
  const count = cmap.getUint16(2);
  for (let i = 0; i < count; i++) {
    const platform = cmap.getUint16(4 + i * 8);
    const encoding = cmap.getUint16(6 + i * 8);
    if (!(platform === 3 && encoding === 1) && platform !== 0) continue;
    const at = cmap.getUint32(8 + i * 8);
    if (cmap.getUint16(at) !== 4) continue;
    const segments = cmap.getUint16(at + 6) / 2;
    const ends = at + 14;
    const starts = ends + segments * 2 + 2;
    const deltas = starts + segments * 2;
    const offsets = deltas + segments * 2;
    for (let s = 0; s < segments; s++) {
      if (code > cmap.getUint16(ends + s * 2)) continue;
      if (code < cmap.getUint16(starts + s * 2)) return null;
      const delta = cmap.getUint16(deltas + s * 2);
      const offset = cmap.getUint16(offsets + s * 2);
      if (offset === 0) return (code + delta) & 0xffff;
      const glyph = cmap.getUint16(offsets + s * 2 + offset + (code - cmap.getUint16(starts + s * 2)) * 2);
      return glyph === 0 ? null : (glyph + delta) & 0xffff;
    }
  }
  return null;
}

/** The weighted average width of {@link WEIGHTS}, or `null` when a table is missing or a letter has no glyph. */
function textWidth(tables: Map<string, Uint8Array>, hhea: DataView, transformed: boolean): number | null {
  try {
    const cmap = table(tables, "cmap", 4);
    // A transformed WOFF2 `hmtx` starts with a flags byte; the advance widths come first either way.
    const hmtx = table(tables, "hmtx", 4);
    const start = transformed ? 1 : 0;
    const stride = transformed ? 2 : 4;
    const metrics = hhea.getUint16(34);
    let total = 0;
    for (const [char, weight] of Object.entries(WEIGHTS)) {
      const glyph = glyphOf(cmap, char.charCodeAt(0));
      if (glyph === null) return null;
      // Glyphs past the last full metric share its advance width.
      total += hmtx.getUint16(start + Math.min(glyph, metrics - 1) * stride) * weight;
    }
    return Math.round(total / 1000);
  } catch {
    return null;
  }
}

const percent = (value: number): string => `${(Math.round(value * 10000) / 100).toString()}%`;

/**
 * The `@font-face` of `<family> Fallback`: a local font scaled to take the room the web font will take.
 *
 * @example
 * ```ts
 * fallbackFace("Inter", metrics, "sans-serif");
 * // '@font-face{font-family:"Inter Fallback";src:local("Arial");size-adjust:107.06%;ascent-override:90.49%;...}'
 * ```
 */
export function fallbackFace(family: string, metrics: FontMetrics, kind: "sans-serif" | "serif" | "monospace"): string {
  const local = LOCAL[kind];
  const sizeAdjust =
    metrics.averageWidth / metrics.unitsPerEm / (local.metrics.averageWidth / local.metrics.unitsPerEm);
  const scaled = (value: number) => percent(Math.abs(value) / metrics.unitsPerEm / sizeAdjust);
  return (
    `@font-face{font-family:"${family} Fallback";src:local("${local.local}");size-adjust:${percent(sizeAdjust)};` +
    `ascent-override:${scaled(metrics.ascent)};descent-override:${scaled(metrics.descent)};` +
    `line-gap-override:${scaled(metrics.lineGap)}}`
  );
}
