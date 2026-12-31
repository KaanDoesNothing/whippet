/**
 * Names of content-hashed assets (decision 0371). An imported file is served as `<stem>.<hash>.<ext>`, and a
 * resized copy of an image as `<stem>.<hash>.<width>w.<ext>`. The server only looks up names that match
 * {@link parseAssetName}, which never contain a separator or a dot segment.
 */

/** The folder of assets inside a build output, and the URL folder under the plugin's `path`. */
export const ASSETS_DIR = "_whippet/assets";

/**
 * The files an import may name, by lowercase extension, with the `Content-Type` they are served with. Images get
 * their size read; the others are only hashed.
 */
export const ASSET_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
};

/** The extensions of {@link ASSET_TYPES} whose size is read, so they import as an `ImageAsset`. */
export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set(["png", "jpg", "jpeg", "webp", "avif", "gif", "svg"]);

/** Matches an import specifier or path that the asset loader claims. */
export const ASSET_FILE = /\.(?:png|jpe?g|webp|avif|gif|svg|ico|woff2?)$/i;

/** The steps of the `srcset` ladder, in pixels: common phone, tablet and desktop widths at 1x and 2x. */
export const WIDTHS: readonly number[] = [320, 640, 960, 1280, 1920, 2560];

const RESIZED: ReadonlySet<string> = new Set(["png", "jpg", "jpeg", "webp"]);

const NAME = /^([A-Za-z0-9_-]{1,48})\.([a-f0-9]{16})(?:\.([1-9]\d{1,4})w)?\.([a-z0-9]{2,5})$/;

/**
 * The lowercase extension of a path, without the dot.
 *
 * @example
 * ```ts
 * extensionOf("/app/assets/Hero.JPG"); // "jpg"
 * ```
 */
export function extensionOf(path: string): string {
  // Not `extname`, which gives "" for a name that only has an extension, such as `.svg`.
  return (/\.([^./\\]+)$/.exec(path)?.[1] ?? "").toLowerCase();
}

/**
 * The first 16 hex digits of the SHA-256 of a file's bytes.
 *
 * @example
 * ```ts
 * contentHashOf(new Uint8Array([1, 2, 3])); // sixteen hex characters
 * ```
 */
export function contentHashOf(bytes: Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 16);
}

/**
 * The served name of an imported file: its name reduced to letters, digits, `-` and `_` (so the URL needs no
 * escaping and says what the file is), a hash of its content, and its extension.
 *
 * @example
 * ```ts
 * assetFileName("/app/assets/My Logo.svg", bytes); // "My-Logo.3f9a0c1d2e4b5a6c.svg"
 * ```
 */
export function assetFileName(path: string, bytes: Uint8Array): string {
  const extension = extensionOf(path);
  // Both separators, whatever the OS: `node:path` on Linux would keep `C:\app\` as part of a Windows path's name.
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  const stem =
    name
      .slice(0, name.length - extension.length - (extension === "" ? 0 : 1))
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "asset";
  return `${stem}.${contentHashOf(bytes)}.${extension}`;
}

/**
 * The served name of an image resized to `width` pixels.
 *
 * @example
 * ```ts
 * variantFileName("hero.3f9a0c1d2e4b5a6c.jpg", 640); // "hero.3f9a0c1d2e4b5a6c.640w.jpg"
 * ```
 */
export function variantFileName(name: string, width: number): string {
  const dot = name.lastIndexOf(".");
  return `${name.slice(0, dot)}.${String(width)}w${name.slice(dot)}`;
}

/**
 * The parts of a served asset name: the name of the imported file it comes from, and the width of a resized copy
 * (or `null` for the file itself). `null` for anything that is not such a name, so a request can never reach
 * another file.
 *
 * @example
 * ```ts
 * parseAssetName("hero.3f9a0c1d2e4b5a6c.640w.jpg"); // { file: "hero.3f9a0c1d2e4b5a6c.jpg", width: 640 }
 * parseAssetName("../secret.txt"); // null
 * ```
 */
export function parseAssetName(name: string): { readonly file: string; readonly width: number | null } | null {
  const match = NAME.exec(name);
  if (match === null) return null;
  const [, stem = "", hash = "", width, extension = ""] = match;
  if (ASSET_TYPES[extension] === undefined) return null;
  return { file: `${stem}.${hash}.${extension}`, width: width === undefined ? null : Number(width) };
}

/**
 * The widths an image gets resized copies at, for `srcset` (decision 0372): every step of a fixed ladder below the
 * image's own width. Only JPEG, PNG and WebP are resized; Bun cannot encode GIF, and AVIF only with an OS codec.
 *
 * @example
 * ```ts
 * variantWidths("jpg", 1500); // [320, 640, 960, 1280]
 * variantWidths("svg", 1500); // []
 * ```
 */
export function variantWidths(extension: string, width: number): number[] {
  if (!RESIZED.has(extension)) return [];
  return WIDTHS.filter((step) => step < width);
}
