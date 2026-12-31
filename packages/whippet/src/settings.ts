/**
 * The parts of `whippet.config.ts` that the loader and the build need before the app exists: Markdown options,
 * the content directory and prerendering (decisions 0160, 0163 and 0165). Read without the checks the plugin
 * makes, because compiling a file must not depend on a valid secret.
 */
import { existsSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { resolvedConfig } from "./modules/project";
import type { Highlight } from "./compiler/markdown";
import type { CollectionConfig, ContentConfig } from "./content/config";
import type { PrerenderOptions } from "./prerender/options";

/**
 * The `markdown` option: how `.md` files and `@markdown` blocks compile.
 *
 * @example
 * ```ts
 * import { createHighlighter } from "shiki";
 * const shiki = await createHighlighter({ themes: ["github-dark"], langs: ["ts"] });
 * const markdown: MarkdownConfig = { highlight: (code, lang) => shiki.codeToHtml(code, { lang, theme: "github-dark" }) };
 * ```
 */
export interface MarkdownConfig {
  /**
   * Highlights fenced code blocks that name a language, at compile time. Returns HTML, inserted as is, so it
   * must escape the code it receives.
   */
  readonly highlight?: Highlight;
  /**
   * Lets raw HTML in `.md` files through. Off by default; a collection can turn it on for its own folder.
   * `@markdown` blocks in templates never allow raw HTML.
   */
  readonly allowHtml?: boolean;
  /**
   * Turns `:shortcode:` (`:tada:`, `:thumbsUp:`) into accessible emoji in `.md` files (decision 0510). Off by
   * default; an unknown shortcode stays as written, with a warning.
   */
  readonly emoji?: boolean;
}

/**
 * The build-time parts of a project's config.
 *
 * @example
 * ```ts
 * const settings: ProjectSettings = { markdown: {}, content: {}, prerender: undefined };
 * ```
 */
export interface ProjectSettings {
  readonly markdown: MarkdownConfig;
  readonly content: ContentConfig;
  readonly prerender: boolean | PrerenderOptions | undefined;
  /** The `pages` option, when the config sets one: where file routes live, `app/pages` by default. */
  readonly pages?: string;
}

/** The content directory when the config names none. */
export const DEFAULT_CONTENT_DIR = "app/content";

const NO_SETTINGS: ProjectSettings = { markdown: {}, content: {}, prerender: undefined };

function objectAt(config: object, key: string): object | undefined {
  const value: unknown = Reflect.get(config, key);
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null) throw new TypeError(`whippet.config: \`${key}\` must be an object.`);
  return value;
}

/**
 * Picks the build-time settings out of a config object, checking their shape.
 *
 * @example
 * ```ts
 * settingsOf({ secret, markdown: { allowHtml: true } }); // { markdown: { allowHtml: true }, content: {}, ... }
 * ```
 */
export function settingsOf(config: unknown): ProjectSettings {
  if (typeof config !== "object" || config === null) return NO_SETTINGS;
  const markdown = objectAt(config, "markdown") ?? {};
  const highlight: unknown = Reflect.get(markdown, "highlight");
  if (highlight !== undefined && typeof highlight !== "function") {
    throw new TypeError("whippet.config: `markdown.highlight` must be a function (code, lang) => html.");
  }
  const content = objectAt(config, "content") ?? {};
  const prerender: unknown = Reflect.get(config, "prerender");
  if (
    prerender !== undefined &&
    typeof prerender !== "boolean" &&
    (typeof prerender !== "object" || prerender === null)
  ) {
    throw new TypeError("whippet.config: `prerender` must be true, false or an object.");
  }
  // Each value was checked to be an object (or a boolean for prerender). Every field of these options is optional,
  // so an object is assignable; the field types are the ones defineConfig checked in the config file itself.
  const pages: unknown = Reflect.get(config, "pages");
  return typeof pages === "string" ? { markdown, content, prerender, pages } : { markdown, content, prerender };
}

/**
 * Imports the project's `whippet.config.ts` (or `.js`) from `root`, if there is one, and returns its build-time
 * settings.
 *
 * @example
 * ```ts
 * const { markdown } = await readSettings(process.cwd());
 * ```
 */
export async function readSettings(root: string): Promise<ProjectSettings> {
  const name = ["whippet.config.ts", "whippet.config.js"].find((file) => existsSync(join(root, file)));
  if (name === undefined) return NO_SETTINGS;
  const module: unknown = await import(pathToFileURL(resolve(root, name)).href);
  const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
  // With its layers and modules applied, so a base layer's `markdown` counts too (decision 0433).
  return settingsOf(await resolvedConfig(config, root));
}

/**
 * The collection a file belongs to, when it lies in a folder of the content directory.
 *
 * @example
 * ```ts
 * collectionOf("/repo/app/content/blog/hello.md", "/repo", {}); // { name: "blog", config: undefined }
 * ```
 */
export function collectionOf(
  file: string,
  root: string,
  content: ContentConfig,
): { readonly name: string; readonly config: CollectionConfig | undefined } | null {
  const dir = resolve(root, content.dir ?? DEFAULT_CONTENT_DIR);
  const path = relative(dir, resolve(file));
  const parts = path.split(sep);
  // Another drive on Windows gives an absolute path; `..` means the file is outside the content directory.
  if (isAbsolute(path) || parts[0] === ".." || parts.length < 2) return null;
  const name = parts[0] ?? "";
  return { name, config: content.collections?.[name] };
}

/**
 * Whether raw HTML is allowed in `file`: its collection's `allowHtml` when it sets one, else `markdown.allowHtml`.
 *
 * @example
 * ```ts
 * allowHtmlFor("/repo/app/content/docs/a.md", "/repo", settings); // true when collections.docs.allowHtml is
 * ```
 */
export function allowHtmlFor(file: string, root: string, settings: ProjectSettings): boolean {
  const own = collectionOf(file, root, settings.content)?.config?.allowHtml;
  return own ?? settings.markdown.allowHtml ?? false;
}
