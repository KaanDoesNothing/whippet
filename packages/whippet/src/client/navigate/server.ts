/**
 * Server side of navigation (decisions 0310 and 0311): checks the `navigation` option, bundles the navigation
 * script, serves it under the plugin's `path`, and writes the tags `@whippetHead` adds to every page. This module
 * runs on the server and is never part of the bundle it builds.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SPA_ENV } from "../../fetch-config";
import { MAX_CACHE, settingsTag, type PrefetchMode } from "./settings";

/**
 * The `navigation` option of the plugin and the config.
 *
 * @example
 * ```ts
 * whippet({ secret, navigation: true });
 * whippet({ secret, navigation: { prefetch: "viewport", progress: false, cache: 20 } });
 * ```
 */
export type NavigationOption =
  | boolean
  | {
      /** `"hover"` (default): links are fetched on hover, focus or press; `"viewport"`: also when they scroll into view; `false`: only links marked `data-prefetch`. */
      readonly prefetch?: PrefetchMode;
      /** Show a progress bar when a page takes longer than 150 ms. Default `true`. */
      readonly progress?: boolean;
      /** How many pages the back/forward and prefetch caches keep, `0` to `50`. Default `10`. */
      readonly cache?: number;
    };

/** The resolved option, without the build id. */
export interface NavigationConfig {
  readonly prefetch: PrefetchMode;
  readonly progress: boolean;
  readonly cache: number;
}

/** The navigation script's file inside a build output, written by `whippet build`. */
export const NAVIGATION_FILE = "_whippet/navigate.js";

const ENTRY = join(import.meta.dir, "entry.ts");
const PREFETCH_MODES: readonly unknown[] = ["hover", "viewport", false];

/**
 * Checks the option and fills in defaults, or returns `null` when navigation is off. Throws at startup on a value
 * of the wrong kind, so a typo in a plain JavaScript config is not silently ignored.
 *
 * @example
 * ```ts
 * navigationConfig(true); // { prefetch: "hover", progress: true, cache: 10 }
 * navigationConfig(undefined); // null
 * ```
 */
export function navigationConfig(option: NavigationOption | undefined): NavigationConfig | null {
  if (option === undefined || option === false) return null;
  const given = option === true ? {} : option;
  const prefetch = given.prefetch ?? "hover";
  const progress = given.progress ?? true;
  const cache = given.cache ?? 10;
  // The type rules these out, but a plain JavaScript config is not type checked.
  if (!PREFETCH_MODES.includes(prefetch)) {
    throw new Error('whippet({ navigation: { prefetch } }): use "hover", "viewport" or false.');
  }
  if (typeof progress !== "boolean") throw new Error("whippet({ navigation: { progress } }): use true or false.");
  if (!Number.isInteger(cache) || cache < 0 || cache > MAX_CACHE) {
    throw new Error(`whippet({ navigation: { cache } }): use a whole number from 0 to ${String(MAX_CACHE)}.`);
  }
  return { prefetch, progress, cache };
}

/**
 * Bundles the navigation script: one minified ES module for browsers, without the live runtime.
 *
 * @example
 * ```ts
 * const code = await bundleNavigation();
 * ```
 */
export async function bundleNavigation(): Promise<string> {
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
    throw new Error(`whippet: could not bundle the navigation script.\n${reasons}`);
  }
  return output.text();
}

/**
 * Options of {@link createNavigationAsset}.
 *
 * @example
 * ```ts
 * const options: NavigationAssetOptions = { root, production: false, path: "/_whippet", config, buildId: () => "b1" };
 * ```
 */
export interface NavigationAssetOptions {
  /** The plugin's root: a build output keeps the script at `<root>/_whippet/navigate.js`. */
  readonly root: string;
  /** Read the build's file when it exists, instead of bundling from source. */
  readonly production: boolean;
  /** The plugin's `path`; the script is served at `<path>/navigate/<hash>.js`. */
  readonly path: string;
  readonly config: NavigationConfig;
  /** The build id, read per page: a built server sets it after the plugin was created (decision 0181). */
  readonly buildId: () => string;
}

/** The navigation script of one plugin: the head tags that load it and the handler that serves it. */
export interface NavigationAsset {
  /** The settings meta tag and `<script type="module">`, for the head of every page. */
  readonly head: () => Promise<string>;
  /** Answers `GET <path>/navigate/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

/**
 * Creates the navigation asset of a plugin. Nothing is bundled or read until the first page or script request.
 *
 * @example
 * ```ts
 * const navigation = createNavigationAsset({ root, production, path: "/_whippet", config, buildId: () => live.buildId });
 * const tags = await navigation.head();
 * ```
 */
export function createNavigationAsset(options: NavigationAssetOptions): NavigationAsset {
  const prefix = `${options.path}/navigate/`;
  let loading: Promise<{ readonly code: string; readonly url: string }> | null = null;
  const load = () => {
    if (loading === null) {
      loading = (async () => {
        const built = Bun.file(join(options.root, NAVIGATION_FILE));
        const code = options.production && (await built.exists()) ? await built.text() : await bundleNavigation();
        const hash = new Bun.CryptoHasher("sha256").update(code).digest("hex").slice(0, 16);
        return { code, url: `${prefix}${hash}.js` };
      })();
      // A failed bundle is tried again on the next page, after the error reached the developer.
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  };
  return {
    async head() {
      const { url } = await load();
      const meta = settingsTag({ build: options.buildId(), ...options.config });
      // The URL is the plugin path (checked at startup to be `[\w\-./]`) and hex, so it needs no escaping.
      return `${meta}<script type="module" src="${url}"></script>`;
    },
    async serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(prefix)) return null;
      const script = await load();
      if (pathname !== script.url) return null;
      return new Response(request.method === "HEAD" ? null : script.code, {
        headers: {
          "content-type": "text/javascript; charset=utf-8",
          // The name is a hash of the content, so it never changes.
          "cache-control": "public, max-age=31536000, immutable",
          "x-content-type-options": "nosniff",
        },
      });
    },
  };
}

/**
 * Whether the project's `whippet.config.ts` (or `.js`) in `root` turns navigation on, so `whippet build` writes
 * the script into the output. Without a config file navigation is off.
 *
 * @example
 * ```ts
 * if (await configUsesNavigation(root)) await Bun.write(join(out, NAVIGATION_FILE), await bundleNavigation());
 * ```
 */
export async function configUsesNavigation(root: string): Promise<boolean> {
  for (const name of ["whippet.config.ts", "whippet.config.js"]) {
    const path = join(root, name);
    if (!(await Bun.file(path).exists())) continue;
    const module: unknown = await import(pathToFileURL(path).href);
    const config: unknown = typeof module === "object" && module !== null ? Reflect.get(module, "default") : undefined;
    const option: unknown =
      typeof config === "object" && config !== null ? Reflect.get(config, "navigation") : undefined;
    // An SPA build turns navigation on unless the config turns it off (decision 0508).
    if (option === undefined) return Bun.env[SPA_ENV] === "1";
    return option !== false;
  }
  return Bun.env[SPA_ENV] === "1";
}
