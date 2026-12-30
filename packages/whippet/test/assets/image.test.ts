/**
 * Asset values (decision 0370) and the `image()` helper of `whippet-lang/image` (decision 0374), through real
 * imports of the fixtures: the test preload registers the loader.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { asset, assetGraph, assetUrl, imageAsset, setAssetBase } from "../../src/assets/value";
import { image } from "../../src/image";
import dot from "./fixtures/dot.png";
import logo from "./fixtures/logo.svg";
import photo from "./fixtures/photo.jpg";

afterEach(() => {
  setAssetBase("/_whippet");
});

describe("asset imports", () => {
  test("an image import holds its hashed URL, type, size and resized copies", () => {
    expect(photo.src).toMatch(/^\/_whippet\/assets\/photo\.[a-f0-9]{16}\.jpg$/);
    expect(photo.type).toBe("image/jpeg");
    expect([photo.width, photo.height]).toEqual([1000, 500]);
    expect(photo.variants).toEqual(
      [320, 640, 960].map((width) => ({
        src: photo.src.replace(/\.jpg$/, `.${String(width)}w.jpg`),
        width,
        height: width / 2,
      })),
    );
    expect(logo).toMatchObject({ type: "image/svg+xml", width: 120, height: 40, variants: [] });
    expect(dot.variants).toEqual([]);
  });

  test("the loader records each imported file for the server", () => {
    const name = photo.src.slice(photo.src.lastIndexOf("/") + 1);
    const record = assetGraph().get(name);
    expect(record?.source.replaceAll("\\", "/")).toEndWith("/test/assets/fixtures/photo.jpg");
    expect(record?.widths).toEqual([320, 640, 960]);
  });

  test("URLs follow the plugin path, read when used", () => {
    setAssetBase("/assets-base/");
    expect(photo.src).toStartWith("/assets-base/assets/photo.");
    expect(photo.variants[0]?.src).toStartWith("/assets-base/assets/photo.");
    expect(assetUrl("a.0123456789abcdef.png")).toBe("/assets-base/assets/a.0123456789abcdef.png");
  });

  test("values are frozen and spread into plain objects", () => {
    const font = asset("inter.0123456789abcdef.woff2", "font/woff2");
    expect({ ...font }).toEqual({ src: "/_whippet/assets/inter.0123456789abcdef.woff2", type: "font/woff2" });
    expect(Object.isFrozen(font)).toBe(true);
    expect(Object.isFrozen(imageAsset("a.0123456789abcdef.png", "image/png", 1, 1, []))).toBe(true);
  });

  test("assetGraph is one record per process", () => {
    expect(assetGraph()).toBe(assetGraph());
  });
});

describe("image()", () => {
  test("lazy by default, with srcset over the copies and the original, and default sizes", () => {
    const attributes = image(photo, { alt: "A photo" });
    expect(attributes).toEqual({
      src: photo.src,
      alt: "A photo",
      width: 1000,
      height: 500,
      srcset: [...photo.variants.map((v) => `${v.src} ${String(v.width)}w`), `${photo.src} 1000w`].join(", "),
      sizes: "(max-width: 1000px) 100vw, 1000px",
      loading: "lazy",
      decoding: "async",
    });
  });

  test("a priority image loads at once with high fetch priority", () => {
    const attributes = image(photo, { alt: "", priority: true, sizes: "50vw" });
    expect(attributes).toMatchObject({ loading: "eager", fetchpriority: "high", sizes: "50vw", alt: "" });
    expect(attributes.decoding).toBeUndefined();
  });

  test("a drawn width scales the height and the default sizes; widths limits srcset", () => {
    const attributes = image(photo, { alt: "x", width: 400, widths: [640] });
    expect(attributes).toMatchObject({ width: 400, height: 200, sizes: "(max-width: 400px) 100vw, 400px" });
    expect(attributes.srcset).toBe(`${photo.src.replace(/\.jpg$/, ".640w.jpg")} 640w, ${photo.src} 1000w`);
  });

  test("an image without copies gets no srcset or sizes", () => {
    expect(image(logo, { alt: "Logo", sizes: "10rem" })).toEqual({
      src: logo.src,
      alt: "Logo",
      width: 120,
      height: 40,
      loading: "lazy",
      decoding: "async",
    });
  });

  test("throws without an alt text or with a width that is not a positive number", () => {
    // A caller without types, such as plain JavaScript, can leave `alt` out.
    const untyped: unknown = {};
    expect(() => {
      Reflect.apply(image, undefined, [photo, untyped]);
    }).toThrow("needs an `alt` text");
    for (const width of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => image(photo, { alt: "x", width })).toThrow("width must be a positive number");
    }
  });
});
