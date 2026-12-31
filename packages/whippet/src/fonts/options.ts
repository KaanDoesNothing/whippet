/**
 * The `fonts` option (decision 0461): the font families a site uses, where each comes from, and the checks made at
 * startup so a typo stops the server with one clear message.
 */

/**
 * Where a family's files come from:
 * - `"google"`: Google Fonts, downloaded when the site builds (and cached in `.whippet/fonts` in development), then
 *   served by the site itself, so visitors never contact Google;
 * - `"local"`: files in `app/fonts/` named `<family>-<weight>[-italic].woff2`, such as `inter-700-italic.woff2`;
 * - a path such as `"./app/fonts/inter.woff2"`: one file for every weight, as with a variable font.
 *
 * @example
 * ```ts
 * const source: FontSource = "google";
 * ```
 */
export type FontSource = "google" | "local" | (string & {});

/**
 * One font family.
 *
 * @example
 * ```ts
 * const family: FontFamily = { name: "Inter", weights: [400, 700], source: "google" };
 * ```
 */
export interface FontFamily {
  /** The family name, as CSS uses it: `font-family: "Inter"`. */
  readonly name: string;
  /** The weights to load. Default `[400]`. */
  readonly weights?: readonly number[];
  /** `"normal"`, `"italic"` or both. Default `["normal"]`. */
  readonly styles?: readonly ("normal" | "italic")[];
  readonly source: FontSource;
  /** Google Fonts subsets to download. Default `["latin", "latin-ext"]`. */
  readonly subsets?: readonly string[];
  /** The generic family the fallback metrics imitate, and the last name in `--font-<name>`. Default `"sans-serif"`. */
  readonly fallback?: "sans-serif" | "serif" | "monospace";
  /** Preload the first weight's Latin file, so text shows in the font on first paint. Default `true`. */
  readonly preload?: boolean;
}

/**
 * The `fonts` option of `whippet.config.ts`.
 *
 * @example
 * ```ts
 * defineConfig({ secret, fonts: { families: [{ name: "Inter", weights: [400, 700], source: "google" }] } });
 * ```
 */
export interface FontsOptions {
  /** The families to self-host, such as `{ name: "Inter", weights: [400, 700], source: "google" }`. Required. */
  readonly families: readonly FontFamily[];
}

/** A family with its defaults filled in. */
export interface FontFamilyConfig {
  readonly name: string;
  readonly slug: string;
  readonly weights: readonly number[];
  readonly styles: readonly ("normal" | "italic")[];
  readonly source: FontSource;
  readonly subsets: readonly string[];
  readonly fallback: "sans-serif" | "serif" | "monospace";
  readonly preload: boolean;
}

const STYLES: readonly string[] = ["normal", "italic"];

function fail(where: string, problem: string, fix: string): never {
  throw new TypeError(`whippet: fonts.${where}: ${problem}. ${fix}.`);
}

/**
 * The family name in lower case with `-` for anything but letters and digits: `"Fira Code"` is `fira-code`.
 *
 * @example
 * ```ts
 * fontSlug("Fira Code"); // "fira-code"
 * ```
 */
export function fontSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Checks the `fonts` option and fills in defaults; `[]` without one. Throws a `TypeError` naming the family.
 *
 * @example
 * ```ts
 * fontsConfig({ families: [{ name: "Inter", source: "google" }] })[0]?.weights; // [400]
 * ```
 */
export function fontsConfig(options: FontsOptions | undefined): FontFamilyConfig[] {
  if (options === undefined) return [];
  // Read as `unknown`, so the check does not narrow the list to `any[]`; a plain JavaScript config may pass anything.
  const list: unknown = options.families;
  if (!Array.isArray(list)) fail("families", "is not a list", "Give a list of { name, source }");
  const seen = new Set<string>();
  return options.families.map((family, index) => {
    const where = `families[${String(index)}]`;
    // Quotes, backslashes and angle brackets could end the CSS string or the style element.
    if (typeof family.name !== "string" || !/^[\w -]{1,64}$/.test(family.name)) {
      fail(`${where}.name`, "must be letters, digits, spaces or -", 'Write a family name such as "Inter"');
    }
    const slug = fontSlug(family.name);
    if (seen.has(slug)) fail(`${where}.name`, `"${family.name}" is listed twice`, "List each family once");
    seen.add(slug);
    const weights = family.weights ?? [400];
    if (weights.length === 0 || weights.some((w) => !Number.isInteger(w) || w < 1 || w > 1000)) {
      fail(`${where}.weights`, "must be whole numbers from 1 to 1000", "Write weights such as [400, 700]");
    }
    const styles = family.styles ?? ["normal"];
    if (styles.length === 0 || styles.some((style) => !STYLES.includes(style))) {
      fail(`${where}.styles`, 'must be "normal" or "italic"', 'Write ["normal", "italic"]');
    }
    if (typeof family.source !== "string" || family.source === "") {
      fail(`${where}.source`, "is missing", 'Use "google", "local" or a path such as "./app/fonts/inter.woff2"');
    }
    if (family.source !== "google" && family.source !== "local" && !/\.woff2?$/i.test(family.source)) {
      fail(`${where}.source`, `"${family.source}" is not a .woff2 or .woff file`, "Convert the font to WOFF2");
    }
    const subsets = family.subsets ?? ["latin", "latin-ext"];
    if (subsets.some((subset) => !/^[a-z-]+$/.test(subset))) {
      fail(`${where}.subsets`, "must be subset names", 'Write ["latin"]');
    }
    const fallback = family.fallback ?? "sans-serif";
    if (!["sans-serif", "serif", "monospace"].includes(fallback)) {
      fail(`${where}.fallback`, "is unknown", 'Use "sans-serif", "serif" or "monospace"');
    }
    return {
      name: family.name,
      slug,
      weights: [...new Set(weights)].sort((a, b) => a - b),
      styles: [...new Set(styles)],
      source: family.source,
      subsets,
      fallback,
      preload: family.preload ?? true,
    };
  });
}
