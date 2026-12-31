/**
 * The fonts of a plugin (decision 0461): the stylesheet under `<path>/fonts/<hash>.css`, the font files under the
 * asset URL folder (`<path>/assets/`, decision 0371) and the preload and stylesheet tags for every page's head. A
 * production build reads the manifest `whippet build` wrote and never downloads; development downloads once into
 * `.whippet/fonts`.
 */
import { existsSync } from "node:fs";
import { mkdir, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { ASSETS_DIR } from "../assets/names";
import { assetGraph, assetUrl } from "../assets/value";
import { fontsConfig, type FontsOptions } from "./options";
import { fontCss, resolveFonts, type ResolvedFonts } from "./resolve";

/** The manifest inside a build output: the resolved fonts, whose files are in the asset folder. */
export const FONTS_MANIFEST = "_whippet/fonts.json";

/**
 * Options of {@link createFonts}.
 *
 * @example
 * ```ts
 * const options: FontsAssetOptions = { root, production: false, path: "/_whippet" };
 * ```
 */
export interface FontsAssetOptions {
  readonly root: string;
  readonly production: boolean;
  readonly path: string;
  /** How files are downloaded; `fetch` by default. */
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** Where problems in development go; `console.error` by default. */
  readonly warn?: (message: string) => void;
}

/**
 * The fonts of one plugin.
 *
 * @example
 * ```ts
 * const fonts = createFonts({ families: [{ name: "Inter", source: "google" }] }, { root, production, path });
 * ```
 */
export interface FontsAsset {
  /** The preload links and the stylesheet link, for every page's head. */
  readonly head: () => Promise<string>;
  /** Answers `GET <path>/fonts/<hash>.css`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

const MIME: Readonly<Record<string, string>> = { woff2: "font/woff2", woff: "font/woff" };

const typeOf = (name: string): string => MIME[name.slice(name.lastIndexOf(".") + 1)] ?? "font/woff2";

/**
 * Creates the fonts of a plugin, or returns `null` without the option. Checks the option now; resolves the files
 * on the first page, so a server starts without waiting for a download.
 *
 * @example
 * ```ts
 * const fonts = createFonts(options.fonts, { root, production, path: "/_whippet" });
 * ```
 */
export function createFonts(option: FontsOptions | undefined, options: FontsAssetOptions): FontsAsset | null {
  const families = fontsConfig(option);
  if (families.length === 0) return null;
  const prefix = `${options.path}/fonts/`;
  const warn =
    options.warn ??
    ((message: string) => {
      console.error(message);
    });
  let loading: Promise<{ readonly css: string; readonly url: string; readonly fonts: ResolvedFonts }> | null = null;
  const load = () => {
    loading ??= (async () => {
      const manifest = Bun.file(join(options.root, FONTS_MANIFEST));
      let fonts: ResolvedFonts;
      if (options.production && (await manifest.exists())) {
        // Written by `buildFonts` below; its files are in the build's asset folder.
        fonts = (await manifest.json()) as ResolvedFonts;
      } else {
        fonts = await resolveFonts(families, {
          root: options.root,
          cacheDir: join(options.root, ".whippet", "fonts"),
          fetch: options.fetch ?? fetch,
        });
        // The asset server answers for recorded names only (decision 0373).
        for (const face of fonts.faces)
          assetGraph().set(face.name, { source: face.file, type: typeOf(face.name), widths: [] });
      }
      const css = fontCss(fonts, assetUrl);
      const hash = new Bun.CryptoHasher("sha256").update(css).digest("hex").slice(0, 16);
      return { css, url: `${prefix}${hash}.css`, fonts };
    })();
    const pending = loading;
    // A failed download is tried again on the next page, after the error reached the developer.
    pending.catch((error: unknown) => {
      if (loading === pending) loading = null;
      warn(error instanceof Error ? error.message : String(error));
    });
    return pending;
  };
  return {
    async head() {
      let loaded;
      try {
        loaded = await load();
      } catch {
        // The page still renders, in the fallback fonts.
        return "";
      }
      // Names are `[\w-]` stems and hex (assetFileName), and the path is checked at startup: no escaping needed.
      const preload = loaded.fonts.preload
        .map((name) => `<link rel="preload" href="${assetUrl(name)}" as="font" type="${typeOf(name)}" crossorigin>`)
        .join("");
      return `${preload}<link rel="stylesheet" href="${loaded.url}">`;
    },
    async serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(prefix)) return null;
      const loaded = await load().catch(() => null);
      if (loaded?.url !== pathname) return null;
      return new Response(request.method === "HEAD" ? null : loaded.css, {
        headers: {
          "content-type": "text/css; charset=utf-8",
          // The name is a hash of the content, so it never changes.
          "cache-control": "public, max-age=31536000, immutable",
          "x-content-type-options": "nosniff",
        },
      });
    },
  };
}

/**
 * Resolves the config's fonts for `whippet build`, downloading what the cache lacks, and writes the files into the
 * output's asset folder and the manifest the production server reads. Returns the number of font files, `0`
 * without the option. A download that fails fails the build.
 *
 * @example
 * ```ts
 * await buildFonts(config, root, join(stage, pluginRoot));
 * ```
 */
export async function buildFonts(
  config: unknown,
  root: string,
  outRoot: string,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<number> {
  const option: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "fonts") : undefined;
  // The plugin checks the option's shape; here only its presence matters.
  const families = fontsConfig(option as FontsOptions | undefined);
  if (families.length === 0) return 0;
  const fonts = await resolveFonts(families, { root, cacheDir: join(root, ".whippet", "fonts"), fetch: fetcher });
  const dir = join(outRoot, ASSETS_DIR);
  await mkdir(dir, { recursive: true });
  for (const face of fonts.faces) {
    if (!existsSync(join(dir, face.name))) await copyFile(face.file, join(dir, face.name));
  }
  // The build machine's paths stay out of the output.
  const manifest: ResolvedFonts = { ...fonts, faces: fonts.faces.map((face) => ({ ...face, file: "" })) };
  await Bun.write(join(outRoot, FONTS_MANIFEST), JSON.stringify(manifest));
  return fonts.faces.length;
}
