/**
 * What an asset import evaluates to (decision 0370), and the asset files the loader saw in this process. Compiled
 * asset modules import this file by its path, so the values and the Elysia plugin share one base path and one
 * record; both are also kept on `globalThis`, in case two copies of this module are loaded.
 */
import { variantFileName } from "./names";

/**
 * An imported file: its content-hashed URL under the plugin's `path` and its `Content-Type`.
 *
 * @example
 * ```ts
 * import font from "./inter.woff2"; // { src: "/_whippet/assets/inter.3f9a0c1d2e4b5a6c.woff2", type: "font/woff2" }
 * ```
 */
export interface Asset {
  /** The URL the plugin serves the file at. The name holds a hash of the content, so it changes with the file. */
  readonly src: string;
  /** The MIME type, such as `image/png` or `font/woff2`. */
  readonly type: string;
}

/**
 * A resized copy of an imported image.
 *
 * @example
 * ```ts
 * const variant: ImageVariant = { src: "/_whippet/assets/hero.3f9a0c1d2e4b5a6c.640w.jpg", width: 640, height: 360 };
 * ```
 */
export interface ImageVariant {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

/**
 * An imported image: an {@link Asset} with its intrinsic size in pixels, and the smaller copies the plugin serves
 * for `srcset` (none for SVG, GIF and AVIF, and none below the image's own width).
 *
 * @example
 * ```ts
 * import hero from "./hero.jpg";
 * hero.width; // 1600
 * hero.variants.map((v) => v.width); // [320, 640, 960, 1280]
 * ```
 */
export interface ImageAsset extends Asset {
  readonly width: number;
  readonly height: number;
  readonly variants: readonly ImageVariant[];
}

/**
 * An asset file the loader saw: where its bytes are, its type, and the widths of its resized copies. The server
 * answers only for names it holds, and `whippet build` writes each one into the output.
 *
 * @example
 * ```ts
 * const record: AssetRecord = { source: "/app/assets/hero.jpg", type: "image/jpeg", widths: [320, 640] };
 * ```
 */
export interface AssetRecord {
  readonly source: string;
  readonly type: string;
  readonly widths: readonly number[];
}

/**
 * Asset files by served name (`hero.3f9a0c1d2e4b5a6c.jpg`).
 *
 * @example
 * ```ts
 * const graph: AssetGraph = new Map();
 * await Bun.build({ entrypoints, plugins: [whippetPlugin({ root, assets: graph })] });
 * ```
 */
export type AssetGraph = Map<string, AssetRecord>;

const GRAPH = Symbol.for("whippet.assets");
const BASE = Symbol.for("whippet.assetBase");
const DEFAULT_BASE = "/_whippet";

/**
 * The asset files the loader compiled in this process, shared by the loader and the Elysia plugin.
 *
 * @example
 * ```ts
 * assetGraph().get("hero.3f9a0c1d2e4b5a6c.jpg")?.source; // "/app/assets/hero.jpg"
 * ```
 */
export function assetGraph(): AssetGraph {
  const known: unknown = Reflect.get(globalThis, GRAPH);
  if (known instanceof Map) {
    // Only this function ever stores a value under the symbol.
    return known as AssetGraph;
  }
  const created: AssetGraph = new Map();
  Reflect.set(globalThis, GRAPH, created);
  return created;
}

/**
 * Sets the plugin `path` that asset URLs start with; `whippet()` calls it, so the last plugin created wins, as
 * for `content()`.
 *
 * @example
 * ```ts
 * setAssetBase("/_whippet");
 * ```
 */
export function setAssetBase(path: string): void {
  Reflect.set(globalThis, BASE, path.replace(/\/+$/, ""));
}

/**
 * The URL of a served asset name under the current plugin `path`.
 *
 * @example
 * ```ts
 * assetUrl("hero.3f9a0c1d2e4b5a6c.jpg"); // "/_whippet/assets/hero.3f9a0c1d2e4b5a6c.jpg"
 * ```
 */
export function assetUrl(name: string): string {
  const base: unknown = Reflect.get(globalThis, BASE);
  return `${typeof base === "string" ? base : DEFAULT_BASE}/assets/${name}`;
}

/**
 * The value of a non-image asset import; the loader generates the call. `src` is read when used, so a plugin
 * created after the import still decides the path.
 *
 * @example
 * ```ts
 * export default asset("inter.3f9a0c1d2e4b5a6c.woff2", "font/woff2");
 * ```
 */
export function asset(name: string, type: string): Asset {
  return Object.freeze({
    get src() {
      return assetUrl(name);
    },
    type,
  });
}

/**
 * The value of an image import; the loader generates the call with the size it read and the widths of the resized
 * copies.
 *
 * @example
 * ```ts
 * export default imageAsset("hero.3f9a0c1d2e4b5a6c.jpg", "image/jpeg", 1600, 900, [320, 640, 960, 1280]);
 * ```
 */
export function imageAsset(
  name: string,
  type: string,
  width: number,
  height: number,
  widths: readonly number[],
): ImageAsset {
  return Object.freeze({
    get src() {
      return assetUrl(name);
    },
    type,
    width,
    height,
    get variants() {
      return widths.map((w) => ({
        src: assetUrl(variantFileName(name, w)),
        width: w,
        height: Math.max(1, Math.round((w * height) / width)),
      }));
    },
  });
}
