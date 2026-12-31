/**
 * Server side of the app helpers script (decision 0530): bundles `entry.ts` next to this module for the browser and
 * serves it at `<path>/helpers/<hash>.js`. This module runs on the server and is never part of the bundle.
 *
 * `@whippetHead` links the script only on pages whose HTML uses a helper, so the runtime and other pages do not grow.
 * `whippet build` writes the bundle to `_whippet/helpers.js`, which a production server
 * reads; without it the server bundles from source, as the push script does (decision 0424).
 */
import { join } from "node:path";
import { asset, contentHash } from "../asset";

/** The helpers script's file inside a build output, written by `whippet build`. */
export const HELPERS_FILE = "_whippet/helpers.js";

const ENTRY = join(import.meta.dir, "entry.ts");

/** What {@link usesHelpers} looks for, as one pattern. */
const HELPER_MARKERS = / data-(?:w-poll=|autosave=|load-more|offline)|&quot;(?:undo|queue)/;

/**
 * Attributes in a page's HTML that ask for the helpers script at once. Escaped text cannot hold `="` or a quote
 * that starts a JSON string, so only real attributes (or raw HTML) match; a false match only loads the script.
 *
 * @example
 * ```ts
 * usesHelpers('<form data-autosave="contact">'); // true
 * ```
 */
export function usesHelpers(html: string): boolean {
  // One pass over the page instead of six: about 4 µs rather than 18 µs on a 20 KB page (decision 0810).
  return HELPER_MARKERS.test(html);
}

/**
 * Whether a template's source uses an app helper: the attributes, the `.undo` and `.queue` modifiers, or a
 * `refresh every` line. `whippet build` asks it of every template, so the build writes the script whenever a page
 * could link it. A false match only writes a file.
 *
 * @example
 * ```ts
 * sourceUsesHelpers('form(data-autosave="contact")'); // true
 * ```
 */
export function sourceUsesHelpers(source: string): boolean {
  return /data-(?:autosave|load-more|offline)\b|\.(?:undo|queue)\b|^\s*refresh\s+every\b/m.test(source);
}

/**
 * Bundles the helpers script: one minified ES module for browsers.
 *
 * @example
 * ```ts
 * const code = await bundleHelpers();
 * ```
 */
export async function bundleHelpers(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [ENTRY],
    target: "browser",
    format: "esm",
    minify: true,
    throw: false,
  });
  const output = result.outputs.find((item) => item.kind === "entry-point");
  if (!result.success || output === undefined) {
    const reasons = result.logs.map((log) => log.message).join("\n");
    throw new Error(`whippet: could not bundle the app helpers script.\n${reasons}`);
  }
  return output.text();
}

/**
 * Options of {@link createHelpersAsset}.
 *
 * @example
 * ```ts
 * const options: HelpersAssetOptions = { root: "/repo/site", production: false, path: "/_whippet" };
 * ```
 */
export interface HelpersAssetOptions {
  /** The plugin's root: a build output keeps the script at `<root>/_whippet/helpers.js`. */
  readonly root: string;
  /** Read the build's file when it exists, instead of bundling from source. */
  readonly production: boolean;
  /** The plugin's `path`. */
  readonly path: string;
}

/** The helpers script of one plugin: the head tags and the handler that serves it. */
export interface HelpersAsset {
  /** The script tag for a page's head when `html` uses a helper, otherwise `""`. */
  readonly head: (html: string) => Promise<string>;
  /** Answers `GET <path>/helpers/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

/**
 * Creates the helpers script asset of a plugin. Nothing is bundled or read until the first page that needs it.
 *
 * @example
 * ```ts
 * const helpers = createHelpersAsset({ root, production, path: "/_whippet" });
 * const tags = await helpers.head(html, true);
 * ```
 */
export function createHelpersAsset(options: HelpersAssetOptions): HelpersAsset {
  const prefix = `${options.path}/helpers/`;
  let loading: Promise<{ readonly code: string; readonly url: string }> | null = null;
  const load = () => {
    if (loading === null) {
      loading = (async () => {
        const built = Bun.file(join(options.root, HELPERS_FILE));
        const code = options.production && (await built.exists()) ? await built.text() : await bundleHelpers();
        return { code, url: `${prefix}${contentHash(code)}.js` };
      })();
      // A failed bundle is tried again on the next page, after the error reached the developer.
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  };
  return {
    async head(html) {
      if (!usesHelpers(html)) return "";
      // The URL is the plugin path (checked at startup to be `[\w\-./]`) and hex, so it needs no escaping.
      const { url } = await load();
      return `<script type="module" src="${url}"></script>`;
    },
    async serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(prefix)) return null;
      const script = await load();
      return pathname === script.url ? asset(request, script.code, "text/javascript; charset=utf-8") : null;
    },
  };
}
