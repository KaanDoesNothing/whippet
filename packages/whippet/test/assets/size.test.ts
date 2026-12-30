/**
 * Reading the intrinsic size of imported images (decision 0370).
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { avifSize, imageSize, svgSize } from "../../src/assets/size";

const fixture = (name: string): string => join(import.meta.dir, "fixtures", name);

describe("svgSize", () => {
  test("width and height in pixels win", () => {
    expect(svgSize('<svg width="48" height="24px" viewBox="0 0 10 10"/>')).toEqual({ width: 48, height: 24 });
    expect(svgSize("<svg width='1.5' height='.5'></svg>")).toEqual({ width: 1.5, height: 0.5 });
  });

  test("the viewBox gives the size, or the missing side in proportion", () => {
    expect(svgSize('<svg viewBox="0 0 24 12"/>')).toEqual({ width: 24, height: 12 });
    expect(svgSize('<svg viewBox="0,0,24,12" width="48"/>')).toEqual({ width: 48, height: 24 });
    expect(svgSize('<svg viewBox="0 0 24 12" height="48"/>')).toEqual({ width: 96, height: 48 });
    expect(svgSize('<svg viewBox="0 0 24 12" width="100%" height="2em"/>')).toEqual({ width: 24, height: 12 });
  });

  test("skips the XML declaration, comments and attributes holding `>`", () => {
    const text = `<?xml version="1.0"?>\n<!-- <svg width="1" height="1"> -->\n<svg data-x="a>b" viewBox="0 0 30 20">`;
    expect(svgSize(text)).toEqual({ width: 30, height: 20 });
  });

  test("null without a size or an svg element", () => {
    expect(svgSize("<svg/>")).toBeNull();
    expect(svgSize('<svg viewBox="0 0 0 10"/>')).toBeNull();
    expect(svgSize('<svg viewBox="0 0 10"/>')).toBeNull();
    expect(svgSize('<svg width="-4" height="4"/>')).toBeNull();
    expect(svgSize("<html></html>")).toBeNull();
  });
});

/** The start of an AVIF file: an `ftyp` box, then an `ispe` box with the given size. */
function avif(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(48);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("\0\0\0\x18ftypavif"), 0);
  view.setUint32(24, 20);
  bytes.set(new TextEncoder().encode("ispe"), 28);
  view.setUint32(36, width);
  view.setUint32(40, height);
  return bytes;
}

describe("avifSize", () => {
  test("reads the first ispe box", () => {
    expect(avifSize(avif(1920, 1080))).toEqual({ width: 1920, height: 1080 });
  });

  test("null when there is none, or it is empty", () => {
    expect(avifSize(new Uint8Array(40))).toBeNull();
    expect(avifSize(avif(0, 10))).toBeNull();
    expect(avifSize(avif(1920, 1080).slice(0, 40))).toBeNull();
  });
});

describe("imageSize", () => {
  test("raster images through Bun.Image", async () => {
    expect(await imageSize("photo.jpg", "jpg", await Bun.file(fixture("photo.jpg")).bytes())).toEqual({
      width: 1000,
      height: 500,
    });
    expect(await imageSize("dot.png", "png", await Bun.file(fixture("dot.png")).bytes())).toEqual({
      width: 8,
      height: 8,
    });
  });

  test("SVG and AVIF through the readers here", async () => {
    expect(await imageSize("logo.svg", "svg", await Bun.file(fixture("logo.svg")).bytes())).toEqual({
      width: 120,
      height: 40,
    });
    expect(await imageSize("a.avif", "avif", avif(64, 32))).toEqual({ width: 64, height: 32 });
  });

  test("an error naming the file when the size cannot be read", async () => {
    const text = new TextEncoder().encode("<svg/>");
    await expect(imageSize("/app/icon.svg", "svg", text)).rejects.toThrow("/app/icon.svg has no size");
    await expect(imageSize("/app/a.avif", "avif", text)).rejects.toThrow("/app/a.avif is not an AVIF image");
    await expect(imageSize("/app/b.png", "png", text)).rejects.toThrow("cannot read the size of /app/b.png");
  });
});
