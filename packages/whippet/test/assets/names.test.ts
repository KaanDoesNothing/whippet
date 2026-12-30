/**
 * Served names of imported assets (decision 0371): what the loader writes and what the server accepts.
 */
import { describe, expect, test } from "bun:test";
import {
  assetFileName,
  contentHashOf,
  extensionOf,
  parseAssetName,
  variantFileName,
  variantWidths,
} from "../../src/assets/names";

const BYTES = new TextEncoder().encode("<svg/>");
const HASH = contentHashOf(BYTES);

describe("assetFileName", () => {
  test("keeps a readable stem, adds the content hash and lowercases the extension", () => {
    expect(assetFileName("/app/assets/logo.svg", BYTES)).toBe(`logo.${HASH}.svg`);
    expect(assetFileName("C:\\app\\Hero Shot (2).JPG", BYTES)).toBe(`Hero-Shot-2.${HASH}.jpg`);
    expect(assetFileName("/app/.svg", BYTES)).toBe(`asset.${HASH}.svg`);
    expect(assetFileName("/app/ünïcødé.png", BYTES)).toBe(`n-c-d.${HASH}.png`);
    expect(assetFileName(`/app/${"a".repeat(80)}.png`, BYTES)).toBe(`${"a".repeat(48)}.${HASH}.png`);
  });

  test("changes with the content", () => {
    expect(assetFileName("/a.svg", BYTES)).not.toBe(assetFileName("/a.svg", new TextEncoder().encode("<svg />")));
    expect(HASH).toMatch(/^[a-f0-9]{16}$/);
  });

  test("every name it makes parses back", () => {
    for (const path of ["/x/logo.svg", "/x/Hero Shot.JPEG", "/x/font.woff2", "/x/fav.ico"]) {
      const name = assetFileName(path, BYTES);
      expect(parseAssetName(name)).toEqual({ file: name, width: null });
      expect(parseAssetName(variantFileName(name, 640))).toEqual({ file: name, width: 640 });
    }
  });
});

describe("parseAssetName", () => {
  test("accepts a file and its resized copies", () => {
    expect(parseAssetName(`hero.${HASH}.jpg`)).toEqual({ file: `hero.${HASH}.jpg`, width: null });
    expect(parseAssetName(`hero.${HASH}.1280w.jpg`)).toEqual({ file: `hero.${HASH}.jpg`, width: 1280 });
  });

  test("refuses anything that could name another file", () => {
    for (const name of [
      "",
      "hero.jpg",
      `../hero.${HASH}.jpg`,
      `..%2fhero.${HASH}.jpg`,
      `sub/hero.${HASH}.jpg`,
      `sub\\hero.${HASH}.jpg`,
      `.hero.${HASH}.jpg`,
      `hero.${HASH}.jpg.`,
      `hero.${HASH}.jpg/`,
      `hero.${HASH.toUpperCase()}.jpg`,
      `hero.${HASH.slice(1)}.jpg`,
      `hero.${HASH}.ts`,
      `hero.${HASH}.html`,
      `hero.${HASH}.0640w.jpg`,
      `hero.${HASH}.640.jpg`,
      `hero.${HASH}.jpg:stream`,
      `hero.${HASH}.jpg%00`,
      `hero.${HASH}.jpg.gz`,
    ]) {
      expect(parseAssetName(name)).toBeNull();
    }
  });
});

describe("variantWidths", () => {
  test("steps of the ladder below the image's width, for formats Bun can encode", () => {
    expect(variantWidths("jpg", 1500)).toEqual([320, 640, 960, 1280]);
    expect(variantWidths("jpeg", 640)).toEqual([320]);
    expect(variantWidths("png", 4000)).toEqual([320, 640, 960, 1280, 1920, 2560]);
    expect(variantWidths("webp", 320)).toEqual([]);
    for (const extension of ["svg", "gif", "avif"]) expect(variantWidths(extension, 4000)).toEqual([]);
  });
});

test("extensionOf lowercases and drops the dot", () => {
  expect(extensionOf("/a/B.PNG")).toBe("png");
  expect(extensionOf("/a/b")).toBe("");
});
