/**
 * The glyph check of Open Graph images (decision 0923): fonts' character maps, the text an SVG draws, and the
 * warning that names what no font has.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { fontCoverage, glyphWarning, missingGlyphs, svgText } from "../../src/og/glyphs";

const examples = join(import.meta.dir, "../../../../examples");
const inter = fontCoverage(await Bun.file(join(examples, "site/app/og/inter-bold.ttf")).bytes());
const dejavu = fontCoverage(await Bun.file(join(examples, "magazine/app/og/dejavu-sans-bold.ttf")).bytes());
const code = (char: string): number => char.codePointAt(0) ?? 0;

/** A font with only a `cmap` table holding one format 12 subtable that maps `from`..`to`. */
function format12Font(from: number, to: number): Uint8Array {
  const bytes = new Uint8Array(12 + 16 + 4 + 8 + 28);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, 1);
  bytes.set([0x63, 0x6d, 0x61, 0x70], 12); // "cmap"
  view.setUint32(20, 28); // offset of the table
  view.setUint16(30, 1); // one encoding record
  view.setUint16(32, 3);
  view.setUint16(34, 10);
  view.setUint32(36, 12); // the subtable, 12 bytes into the table
  view.setUint16(40, 12); // format 12
  view.setUint32(52, 1); // one group
  view.setUint32(56, from);
  view.setUint32(60, to);
  view.setUint32(64, 5); // first glyph
  return bytes;
}

describe("fontCoverage", () => {
  test("reads the format 4 character map of real fonts", () => {
    expect(inter(code("A"))).toBe(true);
    expect(inter(code("Ü"))).toBe(false);
    expect(dejavu(code("Ü"))).toBe(true);
    // Latin-1 only: Latin Extended-A is missing.
    expect(dejavu(code("Ā"))).toBe(false);
    expect(dejavu(0x1f600)).toBe(false);
  });

  test("reads format 12, beyond the first plane", () => {
    const emoji = fontCoverage(format12Font(0x1f600, 0x1f64f));
    expect(emoji(0x1f600)).toBe(true);
    expect(emoji(0x1f64f)).toBe(true);
    expect(emoji(0x1f650)).toBe(false);
    expect(emoji(code("A"))).toBe(false);
  });

  test("a file that is no font covers nothing, so its characters are reported", () => {
    expect(fontCoverage(new Uint8Array(8))(code("A"))).toBe(false);
  });
});

describe("svgText and missingGlyphs", () => {
  test("take the text of text elements, decoded, and report each missing character once", () => {
    const svg =
      '<svg><rect/><text x="1">Caf&#233; &amp; <tspan>th&#xE9;</tspan></text><desc>ignored ß</desc>' +
      "<text>Ā&lt;b&gt;&nbsp;</text></svg>";
    expect(svgText(svg)).toBe("Café & thé Ā<b>&nbsp;");
    expect(missingGlyphs(svgText(svg), [inter])).toEqual(["é", "Ā", "<", ">"]); // the subset has no angle brackets either
    expect(missingGlyphs(svgText(svg), [inter, dejavu])).toEqual(["Ā"]);
    // Spaces and invisible characters draw nothing.
    expect(missingGlyphs(" \n" + String.fromCodePoint(0x200b), [])).toEqual([]);
  });

  test("the warning names each character and its code point", () => {
    expect(glyphWarning("/fr", ["à"])).toBe(
      'og: /fr: no font in og.fonts has "à" (U+00E0), so the image draws a box instead. Add a font that has it to ' +
        "og.fonts; later fonts fill in for characters the first lacks.",
    );
  });
});
