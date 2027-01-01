/**
 * The stylesheets `whippet build` extracts (decision 0152): one content-hashed file per distinct stylesheet under
 * `_whippet/styles/` of the output, and a manifest that lists, for every page file, the stylesheets it links.
 */
import { join, sep } from "node:path";

/** The folder of extracted stylesheets inside a build output, and the URL folder under the plugin's `path`. */
export const STYLES_DIR = "_whippet/styles";

/** File name of the manifest inside {@link STYLES_DIR}. */
export const MANIFEST = "manifest.json";

/**
 * What the manifest holds: for each page file (project-relative, `/` separators), the stylesheet file names it
 * links, in order.
 *
 * @example
 * ```ts
 * const manifest: StyleManifest = { pages: { "app/pages/index.whip": ["3f9a0c1d2e4b5a6c.css"] } };
 * ```
 */
export interface StyleManifest {
  readonly pages: Readonly<Record<string, readonly string[]>>;
  /**
   * The stylesheets every page shares, such as Tailwind's: what a page outside `app/pages` links, such as the
   * accounts pages (decision 0888). Missing in manifests of older builds.
   */
  readonly shared?: readonly string[];
}

/**
 * The file name of a stylesheet: a hash of its content, so a changed stylesheet gets a new URL and an unchanged
 * one stays cached.
 *
 * @example
 * ```ts
 * styleFileName("a { color: red }"); // sixteen hex characters and ".css"
 * ```
 */
export function styleFileName(css: string): string {
  return `${new Bun.CryptoHasher("sha256").update(css).digest("hex").slice(0, 16)}.css`;
}

/**
 * Reads the manifest of a build output, or returns `null` when there is none or it cannot be read.
 *
 * @example
 * ```ts
 * const manifest = readManifest("/repo/site/dist");
 * ```
 */
export async function readManifest(root: string): Promise<StyleManifest | null> {
  const file = Bun.file(join(root, STYLES_DIR, MANIFEST));
  if (!(await file.exists())) return null;
  const data: unknown = await file.json();
  if (typeof data !== "object" || data === null) return null;
  const pages: unknown = Reflect.get(data, "pages");
  if (typeof pages !== "object" || pages === null) return null;
  const sheets = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((name) => typeof name === "string" && /^[a-f0-9]+\.css$/.test(name));
  const valid = Object.entries(pages).filter((entry): entry is [string, string[]] => sheets(entry[1]));
  const shared: unknown = Reflect.get(data, "shared");
  return { pages: Object.fromEntries(valid), ...(sheets(shared) ? { shared } : {}) };
}

/**
 * The manifest key of a page file: its path relative to the project, with `/` separators.
 *
 * @example
 * ```ts
 * pageKey("C:\\site\\app\\pages\\index.whip", "C:\\site"); // "app/pages/index.whip"
 * ```
 */
export function pageKey(file: string, root: string): string {
  const prefix = root.endsWith(sep) ? root : root + sep;
  const relative = file.startsWith(prefix) ? file.slice(prefix.length) : file;
  return relative.split(sep).join("/");
}
