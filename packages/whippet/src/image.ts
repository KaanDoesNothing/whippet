/**
 * `whippet-lang/image`: the attributes of a responsive `<img>` for an imported image (decision 0374). Spread them
 * on an `img` element; anything written next to the spread, such as `class`, is added as usual.
 *
 * @example
 * ```whip
 * @import { image } from "whippet-lang/image"
 * @import hero from "../assets/hero.jpg"
 *
 * img({...image(hero, { alt: "The harbour at dawn", sizes: "(min-width: 60rem) 60rem, 100vw", priority: true })})
 * ```
 */
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- a script .d.ts cannot be imported; this brings the image module declarations to importers of whippet-lang/image alone.
/// <reference path="./whip-modules.d.ts" />
import type { ImageAsset } from "./assets/value";

export type { Asset, ImageAsset, ImageVariant } from "./assets/value";

/**
 * Options of {@link image}.
 *
 * @example
 * ```ts
 * const options: ImageOptions = { alt: "Team photo", sizes: "(min-width: 40rem) 40rem, 100vw" };
 * ```
 */
export interface ImageOptions {
  /** What the image shows, for screen readers and when it fails to load. `""` marks a decorative image. */
  readonly alt: string;
  /**
   * How wide the image is drawn, for the browser to pick from `srcset`. Defaults to the full viewport width up to
   * the drawn width: `(max-width: 1600px) 100vw, 1600px`.
   */
  readonly sizes?: string;
  /** The width it is drawn at, in pixels; `height` follows in proportion. Defaults to the image's own width. */
  readonly width?: number;
  /**
   * An image above the fold, such as a hero: loaded at once with `fetchpriority="high"` instead of lazily. Use it
   * for the one image that is the largest thing on first view.
   */
  readonly priority?: boolean;
  /** Only these widths of the resized copies go into `srcset`. Defaults to all of them. */
  readonly widths?: readonly number[];
}

/**
 * The attributes {@link image} returns.
 *
 * @example
 * ```ts
 * const attributes: ImageAttributes = { src: "/_whippet/assets/a.3f9a0c1d2e4b5a6c.png", alt: "", width: 64,
 *   height: 64, loading: "lazy", decoding: "async" };
 * ```
 */
export interface ImageAttributes {
  readonly src: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly srcset?: string;
  readonly sizes?: string;
  readonly loading: "lazy" | "eager";
  readonly decoding?: "async";
  readonly fetchpriority?: "high";
}

/**
 * The attributes of an `<img>` for an imported image: `src`, `alt`, `width` and `height` (so the page does not
 * shift while it loads), `srcset` and `sizes` from the resized copies, and `loading="lazy"` with
 * `decoding="async"`, or `fetchpriority="high"` for a `priority` image. Throws when `alt` is not a string, so a
 * missing description fails the render rather than reaching the page; TypeScript and `whippet check` report it
 * first.
 *
 * @example
 * ```ts
 * import hero from "./hero.jpg";
 * image(hero, { alt: "The harbour at dawn" });
 * // { src: "/_whippet/assets/hero.….jpg", alt: "The harbour at dawn", width: 1600, height: 900,
 * //   srcset: "/_whippet/assets/hero.….320w.jpg 320w, …, /_whippet/assets/hero.….jpg 1600w",
 * //   sizes: "(max-width: 1600px) 100vw, 1600px", loading: "lazy", decoding: "async" }
 * ```
 */
export function image(asset: ImageAsset, options: ImageOptions): ImageAttributes {
  // Checked at runtime too: a template's spread or a JavaScript caller is not always type-checked.
  if (typeof options.alt !== "string") {
    throw new TypeError(
      `image(): ${asset.src} needs an \`alt\` text. Describe it, or pass alt: "" if it is decorative.`,
    );
  }
  const width = options.width ?? asset.width;
  if (!(width > 0) || !Number.isFinite(width)) {
    throw new RangeError(`image(): width must be a positive number of pixels, not ${String(options.width)}.`);
  }
  const height = Math.max(1, Math.round((width * asset.height) / asset.width));
  const variants = asset.variants.filter((v) => options.widths === undefined || options.widths.includes(v.width));
  const responsive =
    variants.length === 0
      ? {}
      : {
          srcset: [...variants.map((v) => `${v.src} ${String(v.width)}w`), `${asset.src} ${String(asset.width)}w`].join(
            ", ",
          ),
          sizes: options.sizes ?? `(max-width: ${String(width)}px) 100vw, ${String(width)}px`,
        };
  const loading: Pick<ImageAttributes, "loading" | "decoding" | "fetchpriority"> =
    options.priority === true ? { loading: "eager", fetchpriority: "high" } : { loading: "lazy", decoding: "async" };
  return { src: asset.src, alt: options.alt, width, height, ...responsive, ...loading };
}
