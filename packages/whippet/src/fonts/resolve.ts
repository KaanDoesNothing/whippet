/**
 * Turns the `fonts` option into files on disk and the CSS that uses them (decisions 0461 and 0462). Remote files are
 * downloaded once into a cache folder, named by a hash of their URL, so later runs work offline; local files are
 * used where they are. The result is plain data, so `whippet build` can write it as a manifest.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { assetFileName, contentHashOf, extensionOf } from "../assets/names";
import { googleFaces, googleCssUrl, type RemoteFace } from "./google";
import { fallbackFace, fontMetrics } from "./metrics";
import type { FontFamilyConfig } from "./options";

/**
 * One `@font-face` of the site: its descriptors, the file on disk and the hashed name it is served under.
 *
 * @example
 * ```ts
 * const face: ResolvedFace = { family: "Inter", style: "normal", weight: "400", unicodeRange: null, file: "/site/.whippet/fonts/1a2b.woff2", name: "inter-latin-400-normal.1a2b3c4d5e6f7a8b.woff2", subset: "latin" };
 * ```
 */
export interface ResolvedFace {
  readonly family: string;
  readonly style: "normal" | "italic";
  readonly weight: string;
  readonly unicodeRange: string | null;
  readonly file: string;
  readonly name: string;
  readonly subset: string | null;
}

/**
 * The fonts of a site, ready for CSS.
 *
 * @example
 * ```ts
 * const fonts: ResolvedFonts = { faces: [], fallbacks: [], variables: [], preload: [] };
 * ```
 */
export interface ResolvedFonts {
  readonly faces: readonly ResolvedFace[];
  /** One fallback `@font-face` per family (decision 0462). */
  readonly fallbacks: readonly string[];
  /** `--font-<slug>` and its value, one per family: `"Inter", "Inter Fallback", sans-serif`. */
  readonly variables: readonly (readonly [string, string])[];
  /** Served names of the files to preload. */
  readonly preload: readonly string[];
}

/**
 * Where {@link resolveFonts} reads and downloads.
 *
 * @example
 * ```ts
 * const options: ResolveFontsOptions = { root: "/site", cacheDir: "/site/.whippet/fonts", fetch };
 * ```
 */
export interface ResolveFontsOptions {
  readonly root: string;
  readonly cacheDir: string;
  /** How files are downloaded. Tests pass a fake; the build and development use `fetch`. */
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
}

const hashOf = (text: string): string => contentHashOf(new TextEncoder().encode(text));

/** Writes through a temporary name, so a crash never leaves half a file under the cached name. */
async function writeCached(path: string, bytes: Uint8Array | string): Promise<void> {
  const temporary = `${path}.${crypto.randomUUID()}.tmp`;
  await Bun.write(temporary, bytes);
  await rename(temporary, path);
}

async function cachedText(url: string, options: ResolveFontsOptions, load: () => Promise<string>): Promise<string> {
  const path = join(options.cacheDir, `${hashOf(url)}.css`);
  if (existsSync(path)) return Bun.file(path).text();
  const text = await load();
  await writeCached(path, text);
  return text;
}

async function cachedFile(url: string, options: ResolveFontsOptions): Promise<string> {
  const path = join(options.cacheDir, `${hashOf(url)}.${extensionOf(new URL(url).pathname) || "woff2"}`);
  if (existsSync(path)) return path;
  const response = await options.fetch(url, {});
  if (!response.ok) throw new Error(`could not download ${url} (HTTP ${String(response.status)})`);
  await writeCached(path, new Uint8Array(await response.arrayBuffer()));
  return path;
}

async function googleFamily(family: FontFamilyConfig, options: ResolveFontsOptions): Promise<RemoteFace[]> {
  const url = googleCssUrl(family);
  // The answer is cached as the list of faces, so a later run needs no network at all.
  const json = await cachedText(url, options, async () => JSON.stringify(await googleFaces(family, options.fetch)));
  // Written above by this module from `googleFaces`.
  return JSON.parse(json) as RemoteFace[];
}

/** `app/fonts/<slug>-<weight>[-italic].woff2` (or `.woff`) for every weight and style of a family. */
async function localFiles(family: FontFamilyConfig, root: string): Promise<Omit<ResolvedFace, "name">[]> {
  const dir = join(root, "app", "fonts");
  const names = existsSync(dir) ? await readdir(dir) : [];
  const faces: Omit<ResolvedFace, "name">[] = [];
  for (const style of family.styles) {
    for (const weight of family.weights) {
      const stem = `${family.slug}-${String(weight)}${style === "italic" ? "-italic" : ""}`;
      const found = names.find((name) => name === `${stem}.woff2` || name === `${stem}.woff`);
      if (found === undefined) {
        throw new Error(`"${family.name}" needs app/fonts/${stem}.woff2 for weight ${String(weight)} ${style}`);
      }
      faces.push({
        family: family.name,
        style,
        weight: String(weight),
        unicodeRange: null,
        file: join(dir, found),
        subset: null,
      });
    }
  }
  return faces;
}

async function familyFaces(
  family: FontFamilyConfig,
  options: ResolveFontsOptions,
): Promise<Omit<ResolvedFace, "name">[]> {
  if (family.source === "google") {
    const remote = await googleFamily(family, options);
    return Promise.all(
      remote.map(async (face) => ({
        family: family.name,
        style: face.style,
        weight: face.weight,
        unicodeRange: face.unicodeRange,
        file: await cachedFile(face.url, options),
        subset: face.subset,
      })),
    );
  }
  if (family.source === "local") return localFiles(family, options.root);
  const file = resolve(options.root, family.source);
  if (!existsSync(file)) throw new Error(`"${family.name}" names ${family.source}, which does not exist`);
  const min = family.weights[0] ?? 400;
  const max = family.weights.at(-1) ?? min;
  // One file for several weights is a variable font: its weight is a range.
  const weight = min === max ? String(min) : `${String(min)} ${String(max)}`;
  return family.styles.map((style) => ({ family: family.name, style, weight, unicodeRange: null, file, subset: null }));
}

/** The face whose file is preloaded and measured: Latin, upright, the weight nearest 400. */
function mainFace<T extends Omit<ResolvedFace, "name">>(faces: readonly T[]): T | undefined {
  const distance = (face: T) => Math.abs(Number(face.weight.split(" ")[0]) - 400);
  return [...faces]
    .filter((face) => face.subset === null || face.subset === "latin")
    .sort((a, b) => (a.style === b.style ? distance(a) - distance(b) : a.style === "normal" ? -1 : 1))[0];
}

/**
 * Resolves every family: downloads what is missing from the cache and reads the metrics of each family's main
 * file. Throws an `Error` naming the family when a file cannot be found or downloaded.
 *
 * @example
 * ```ts
 * const fonts = await resolveFonts(fontsConfig(config.fonts), { root, cacheDir: join(root, ".whippet/fonts"), fetch });
 * ```
 */
export async function resolveFonts(
  families: readonly FontFamilyConfig[],
  options: ResolveFontsOptions,
): Promise<ResolvedFonts> {
  await mkdir(options.cacheDir, { recursive: true });
  const faces: ResolvedFace[] = [];
  const fallbacks: string[] = [];
  const variables: (readonly [string, string])[] = [];
  const preload: string[] = [];
  for (const family of families) {
    let found: Omit<ResolvedFace, "name">[];
    try {
      found = await familyFaces(family, options);
    } catch (error) {
      throw new Error(`whippet: fonts: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    const named: ResolvedFace[] = [];
    for (const face of found) {
      const bytes = await Bun.file(face.file).bytes();
      const stem = [family.slug, face.subset, face.weight.replace(" ", "-"), face.style].filter(Boolean).join("-");
      named.push({ ...face, name: assetFileName(`${stem}.${extensionOf(face.file)}`, bytes) });
    }
    faces.push(...named);
    const main = mainFace(named);
    if (main === undefined) continue;
    if (family.preload) preload.push(main.name);
    try {
      fallbacks.push(fallbackFace(family.name, fontMetrics(await Bun.file(main.file).bytes()), family.fallback));
    } catch {
      // A font whose tables cannot be read still works; only its fallback is not adjusted.
    }
    variables.push([`--font-${family.slug}`, `"${family.name}", "${family.name} Fallback", ${family.fallback}`]);
  }
  return { faces, fallbacks, variables, preload };
}

/**
 * The stylesheet of the fonts: `@font-face` rules with `font-display: swap`, the fallbacks, and a `--font-<slug>`
 * custom property per family on `:root`.
 *
 * @example
 * ```ts
 * fontCss(fonts, (name) => `/_whippet/assets/${name}`);
 * // '@font-face{font-family:"Inter";font-style:normal;font-weight:400;font-display:swap;src:url(...) format("woff2")}...'
 * ```
 */
export function fontCss(fonts: ResolvedFonts, urlOf: (name: string) => string): string {
  const rules = fonts.faces.map((face) => {
    const format = face.name.endsWith(".woff2") ? "woff2" : "woff";
    const range = face.unicodeRange === null ? "" : `;unicode-range:${face.unicodeRange}`;
    return (
      `@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weight};` +
      `font-display:swap;src:url(${urlOf(face.name)}) format("${format}")${range}}`
    );
  });
  const variables = fonts.variables.map(([name, value]) => `${name}:${value}`).join(";");
  return [...rules, ...fonts.fallbacks, ...(variables === "" ? [] : [`:root{${variables}}`])].join("\n") + "\n";
}
