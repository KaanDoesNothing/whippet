/**
 * The built-in extras of the plugin (decision 0460): self-hosted fonts, color mode, generated Open Graph images and
 * `robots.txt`. Each is opt-in through its own config key; this module creates them from the options and gives the
 * plugin one head function, one request handler and the `robots.txt` settings, so `elysia.ts` only wires them in.
 * Icons need no part here: the loader inlines them (decision 0463).
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { colorModeAsset, colorModeConfig, type ColorModeAsset, type ColorModeOption } from "./color-mode/server";
import { createFonts, type FontsAsset } from "./fonts/serve";
import type { FontsOptions } from "./fonts/options";
import { configureOg, ogImageUrls, serveOgImage, type OgOptions } from "./og/serve";
import { robotsConfig, type RobotsConfig } from "./router/robots";
import type { SiteOptions } from "./router/site";

/**
 * The extras' options of the plugin.
 *
 * @example
 * ```ts
 * const options: ExtrasOptions = { colorMode: true, site: { url: "https://example.com", robots: true } };
 * ```
 */
export interface ExtrasOptions {
  readonly fonts?: FontsOptions;
  readonly colorMode?: ColorModeOption;
  readonly og?: OgOptions;
  readonly site?: SiteOptions;
}

/**
 * The extras of one plugin.
 *
 * @example
 * ```ts
 * const extras = createExtras(options, { root, production, path: "/_whippet" });
 * ```
 */
export interface Extras {
  /** Joins the extras' head tags with `other` (the navigation slot), or `undefined` when neither has any. */
  readonly head: (
    other: ((html: string) => Promise<string>) | undefined,
  ) => ((html: string) => Promise<string>) | undefined;
  /** Answers the color mode script, the font stylesheet and Open Graph images, or returns `null`. */
  readonly serve: (request: Request) => Promise<Response | null>;
  /** `robots.txt`, or `null` without `site.robots`. */
  readonly robots: RobotsConfig | null;
}

/** The extras of the plugin created last, for the prerender pass that runs in the same process. */
let current: { readonly colorMode: ColorModeAsset | null; readonly fonts: FontsAsset | null } | null = null;

/**
 * Creates the extras from the plugin's options. Every option is checked now, so a mistake stops startup.
 *
 * @example
 * ```ts
 * const extras = createExtras({ colorMode: true }, { root, production: false, path: "/_whippet" });
 * ```
 */
export function createExtras(
  options: ExtrasOptions,
  context: { readonly root: string; readonly production: boolean; readonly path: string },
): Extras {
  const mode = colorModeConfig(options.colorMode);
  const colorMode = mode === null ? null : colorModeAsset(mode, context.path);
  const fonts: FontsAsset | null = createFonts(options.fonts, context);
  configureOg(options.og, context);
  const robots = robotsConfig(options.site, context.production);
  current = { colorMode, fonts };
  const own = async (): Promise<string> => (colorMode?.tag ?? "") + ((await fonts?.head()) ?? "");
  return {
    head(other) {
      if (colorMode === null && fonts === null) return other;
      return async (html) => (await own()) + (other === undefined ? "" : await other(html));
    },
    async serve(request) {
      return colorMode?.serve(request) ?? (await fonts?.serve(request)) ?? (await serveOgImage(request));
    },
    robots,
  };
}

/**
 * The URLs a prerendered site needs from the extras, as files: generated Open Graph images always, and for a static
 * site (no server) the color mode script and the font stylesheet, which the pages link from the plugin path.
 *
 * @example
 * ```ts
 * for (const url of await extrasFiles(true)) await write(url, await app.handle(new Request(origin + url)));
 * ```
 */
export async function extrasFiles(staticSite: boolean): Promise<string[]> {
  const urls = ogImageUrls();
  if (!staticSite) return urls;
  if (current === null) return urls;
  const tags = (current.colorMode?.tag ?? "") + ((await current.fonts?.head()) ?? "");
  // The script and stylesheet URLs are the only `src` and stylesheet `href` the extras write.
  for (const [, url] of tags.matchAll(/(?:src|rel="stylesheet" href)="([^"]+)"/g))
    if (url !== undefined) urls.push(url);
  return urls;
}

/**
 * Asks the app for every file {@link extrasFiles} lists and writes it into `publicDir` at its URL path, unless a file
 * is there already. Returns the number of files written. A file the app cannot produce fails the prerender.
 *
 * @example
 * ```ts
 * await writeExtrasFiles((request) => app.handle(request), join(root, "public"), true);
 * ```
 */
export async function writeExtrasFiles(
  handle: (request: Request) => Promise<Response>,
  publicDir: string,
  staticSite: boolean,
): Promise<number> {
  let written = 0;
  for (const url of await extrasFiles(staticSite)) {
    const file = join(publicDir, ...url.split("/").filter(Boolean));
    if (existsSync(file)) continue;
    const response = await handle(new Request(`http://localhost${url}`));
    if (!response.ok) throw new Error(`whippet: ${url} answered ${String(response.status)} while prerendering.`);
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, await response.arrayBuffer());
    written++;
  }
  return written;
}
