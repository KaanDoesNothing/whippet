/**
 * The intrinsic size of an imported image, read when it is imported so templates can write `width` and `height`
 * and the browser reserves the space before the image loads (decision 0370). JPEG, PNG, WebP and GIF go through
 * `Bun.Image`, which reads only the header; SVG and AVIF have small readers here, because an SVG is text and Bun
 * reads AVIF only where the operating system has a codec.
 */

/** Width and height in CSS pixels. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/** A length attribute of the root `<svg>`, in pixels: a plain number or one ending in `px`. Other units are `null`. */
function svgLength(value: string | undefined): number | null {
  if (value === undefined) return null;
  const match = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(?:px)?\s*$/.exec(value);
  const number = match?.[1] === undefined ? NaN : Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** The attributes of the first `<svg>` start tag, by lowercase name. */
function svgAttributes(text: string): Map<string, string> | null {
  // Comments, the XML declaration and a doctype may come first; none of them can contain `<svg` that matters.
  const tag = /<svg\b((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(text.replace(/<!--[\s\S]*?-->/g, ""));
  if (tag === null) return null;
  const attributes = new Map<string, string>();
  for (const match of (tag[1] ?? "").matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attributes.set((match[1] ?? "").toLowerCase(), match[2] ?? match[3] ?? "");
  }
  return attributes;
}

/**
 * The size of an SVG from its root element: `width` and `height` in pixels, else the `viewBox`, scaled to keep its
 * ratio when only one of them is given. `null` when it has neither.
 *
 * @example
 * ```ts
 * svgSize('<svg viewBox="0 0 24 12" xmlns="http://www.w3.org/2000/svg"/>'); // { width: 24, height: 12 }
 * svgSize('<svg width="48" viewBox="0 0 24 12"/>'); // { width: 48, height: 24 }
 * ```
 */
export function svgSize(text: string): ImageSize | null {
  const attributes = svgAttributes(text);
  if (attributes === null) return null;
  const width = svgLength(attributes.get("width"));
  const height = svgLength(attributes.get("height"));
  if (width !== null && height !== null) return { width, height };
  const box = (attributes.get("viewbox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , boxWidth = NaN, boxHeight = NaN] = box;
  if (box.length !== 4 || !(boxWidth > 0) || !(boxHeight > 0)) return null;
  if (width !== null) return { width, height: Math.round((width * boxHeight) / boxWidth) };
  if (height !== null) return { width: Math.round((height * boxWidth) / boxHeight), height };
  return { width: boxWidth, height: boxHeight };
}

/**
 * The size of an AVIF image from its first `ispe` (image spatial extents) box, which every AVIF file must have
 * for its primary image. `null` when there is none.
 *
 * @example
 * ```ts
 * avifSize(await Bun.file("photo.avif").bytes()); // { width: 1600, height: 900 }
 * ```
 */
export function avifSize(bytes: Uint8Array): ImageSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // `ispe` is a full box: type, then version and flags (4 bytes), then width and height as 32-bit integers.
  for (let i = 4; i + 16 <= bytes.length; i++) {
    if (bytes[i] !== 0x69 || bytes[i + 1] !== 0x73 || bytes[i + 2] !== 0x70 || bytes[i + 3] !== 0x65) continue;
    const width = view.getUint32(i + 8);
    const height = view.getUint32(i + 12);
    if (width > 0 && height > 0) return { width, height };
  }
  return null;
}

/**
 * The intrinsic size of an image file, by its extension. Throws, naming the file, when the size cannot be read:
 * a template could not lay the image out without it.
 *
 * @example
 * ```ts
 * await imageSize("/app/assets/hero.jpg", "jpg", await Bun.file("/app/assets/hero.jpg").bytes());
 * // { width: 1600, height: 900 }
 * ```
 */
export async function imageSize(path: string, extension: string, bytes: Uint8Array): Promise<ImageSize> {
  if (extension === "svg") {
    const size = svgSize(new TextDecoder().decode(bytes));
    if (size === null) {
      throw new Error(`whippet: ${path} has no size. Give its <svg> element a viewBox, or width and height in pixels.`);
    }
    return size;
  }
  if (extension === "avif") {
    const size = avifSize(bytes);
    if (size === null) throw new Error(`whippet: ${path} is not an AVIF image whose size can be read.`);
    return size;
  }
  try {
    const { width, height } = await new Bun.Image(bytes).metadata();
    return { width, height };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`whippet: cannot read the size of ${path}: ${reason}`, { cause: error });
  }
}
