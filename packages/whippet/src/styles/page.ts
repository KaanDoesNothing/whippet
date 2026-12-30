/**
 * How the Elysia plugin fills `@whippetHead` with styles (decision 0152). In development, and for pages a build
 * did not extract, the page's styles and Tailwind go inline in one `<style>`. A production build links the
 * content-hashed stylesheets `whippet build` wrote, and the plugin serves them.
 */
import { join } from "node:path";
import { fileResponse } from "../server/cache";
import { inlineStyles, type PageStyles } from "../server/head";
import { collectStyles, styleElement } from "../server/styles";
import { STYLES_DIR, pageKey, readManifest, type StyleManifest } from "./manifest";
import { buildTailwind, type TailwindOption } from "./tailwind";

/**
 * Options of {@link createPageStyles}.
 *
 * @example
 * ```ts
 * const options: PageStylesOptions = { root: "/repo/site", production: false, path: "/_whippet" };
 * ```
 */
export interface PageStylesOptions {
  readonly root: string;
  /** Use the build's extracted stylesheets when the output has them. */
  readonly production: boolean;
  /** The plugin's `path`; stylesheets are served under `<path>/styles/`. */
  readonly path: string;
  readonly tailwind?: TailwindOption;
  /** The tag that loads the browser runtime on pages with a live component (decision 0192). */
  readonly live?: () => Promise<string>;
}

/** The page styles of one plugin, and the handler that serves extracted stylesheets. */
export interface PluginStyles {
  readonly styles: PageStyles;
  /** Answers `GET <path>/styles/<hash>.css` from the build output, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

const escapeAttribute = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * Creates the page styles of a plugin. Tailwind is built on first use and kept for the life of the process;
 * `whippet dev` restarts the process on every change, so it never goes stale.
 *
 * @example
 * ```ts
 * const { styles, serve } = createPageStyles({ root, production: false, path: "/_whippet", tailwind: true });
 * ```
 */
export function createPageStyles(options: PageStylesOptions): PluginStyles {
  const { root, path } = options;
  const manifest: Promise<StyleManifest | null> = options.production ? readManifest(root) : Promise.resolve(null);
  const tailwindOption = options.tailwind ?? false;
  let tailwind: Promise<string> | null = null;
  const tailwindCss = (): Promise<string> => {
    if (tailwindOption === false) return Promise.resolve("");
    if (tailwind === null) {
      const building = buildTailwind(root, tailwindOption);
      // A failed build is retried on the next page, after the error reached the developer.
      building.catch(() => {
        tailwind = null;
      });
      tailwind = building;
    }
    return tailwind;
  };
  const prefix = `${path}/styles/`;

  const styles: PageStyles = {
    ...(options.live === undefined ? {} : { live: options.live }),
    async head(roots, page) {
      const built = await manifest;
      const files = page === null ? undefined : built?.pages[pageKey(page, root)];
      if (files !== undefined) {
        return files.map((name) => `<link rel="stylesheet" href="${escapeAttribute(prefix + name)}">`).join("");
      }
      const base = await tailwindCss();
      if (base === "") return inlineStyles(roots);
      return styleElement([base, ...collectStyles(roots).map((style) => style.css)].join("\n"));
    },
  };

  const serve = async (request: Request): Promise<Response | null> => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(prefix)) return null;
    const built = await manifest;
    const name = pathname.slice(prefix.length);
    if (built === null || !/^[a-f0-9]+\.css$/.test(name)) return null;
    const path = join(root, STYLES_DIR, name);
    if (!(await Bun.file(path).exists())) return null;
    // With the precompressed variants `whippet build` wrote next to it (decision 0253).
    return fileResponse(request, path, {
      contentType: "text/css; charset=utf-8",
      // The name is a hash of the content, so it never changes.
      cacheControl: "public, max-age=31536000, immutable",
    });
  };
  return { styles, serve };
}
