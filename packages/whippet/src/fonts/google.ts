/**
 * Google Fonts as a source (decision 0461): the CSS API lists one `@font-face` per weight, style and subset, with
 * the WOFF2 file on `fonts.gstatic.com`. Whippet asks for that list when the site builds (or once in development),
 * downloads the files and serves them itself, so a visitor's browser never contacts Google.
 */
import type { FontFamilyConfig } from "./options";

/**
 * One face of a family on Google Fonts.
 *
 * @example
 * ```ts
 * const face: RemoteFace = { subset: "latin", style: "normal", weight: "400", url: "https://fonts.gstatic.com/s/...", unicodeRange: "U+0000-00FF" };
 * ```
 */
export interface RemoteFace {
  readonly subset: string;
  readonly style: "normal" | "italic";
  /** A weight, or a range such as `100 900` for a variable font. */
  readonly weight: string;
  readonly url: string;
  readonly unicodeRange: string | null;
}

/** A browser the CSS API answers with WOFF2 files. Without one it falls back to TrueType. */
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

/**
 * The CSS API address of a family: `ital,wght` pairs in ascending order, as the API requires.
 *
 * @example
 * ```ts
 * googleCssUrl({ name: "Inter", weights: [400, 700], styles: ["normal"], ... });
 * // "https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,700&display=swap"
 * ```
 */
export function googleCssUrl(family: Pick<FontFamilyConfig, "name" | "weights" | "styles">): string {
  const pairs: string[] = [];
  for (const style of ["normal", "italic"] as const) {
    if (!family.styles.includes(style)) continue;
    for (const weight of family.weights) pairs.push(`${style === "italic" ? "1" : "0"},${String(weight)}`);
  }
  const name = family.name.replaceAll(" ", "+");
  return `https://fonts.googleapis.com/css2?family=${name}:ital,wght@${pairs.join(";")}&display=swap`;
}

const FACE = /\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g;

const property = (block: string, name: string): string | null =>
  new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(block)?.[1]?.trim() ?? null;

/**
 * The faces in a CSS API answer. Only files on `https://fonts.gstatic.com/` are taken, so an answer cannot make the
 * build fetch from anywhere else.
 *
 * @example
 * ```ts
 * const faces = parseGoogleCss(await response.text());
 * faces[0]; // { subset: "latin", style: "normal", weight: "400", url: "https://fonts.gstatic.com/…", unicodeRange: "U+0000-00FF, …" }
 * ```
 */
export function parseGoogleCss(css: string): RemoteFace[] {
  const faces: RemoteFace[] = [];
  for (const [, subset = "", block = ""] of css.matchAll(FACE)) {
    const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)\s'"]+)\)/.exec(block)?.[1];
    const weight = property(block, "font-weight");
    if (url === undefined || weight === null || !/^\d+( \d+)?$/.test(weight)) continue;
    const range = property(block, "unicode-range");
    faces.push({
      subset,
      style: property(block, "font-style") === "italic" ? "italic" : "normal",
      weight,
      url,
      // Unicode ranges are `U+` hex digits, `?`, `-` and commas; anything else is dropped rather than copied.
      unicodeRange: range !== null && /^[\sU+0-9A-Fa-f?,-]+$/.test(range) ? range : null,
    });
  }
  return faces;
}

/**
 * Asks the CSS API for a family's faces in the configured subsets. Throws an `Error` naming the family when the API
 * refuses it, which happens for a misspelled family or a weight it does not have.
 *
 * @example
 * ```ts
 * const faces = await googleFaces(family, fetch);
 * ```
 */
export async function googleFaces(
  family: FontFamilyConfig,
  fetcher: (url: string, init: RequestInit) => Promise<Response>,
): Promise<RemoteFace[]> {
  const url = googleCssUrl(family);
  const response = await fetcher(url, { headers: { "user-agent": USER_AGENT } });
  if (!response.ok) {
    throw new Error(
      `Google Fonts has no "${family.name}" with weights ${family.weights.join(", ")} (HTTP ${String(response.status)}). ` +
        "Check the name and weights at fonts.google.com.",
    );
  }
  const faces = parseGoogleCss(await response.text()).filter((face) => family.subsets.includes(face.subset));
  if (faces.length === 0) {
    throw new Error(`Google Fonts has no "${family.name}" files in the subsets ${family.subsets.join(", ")}.`);
  }
  return faces;
}
