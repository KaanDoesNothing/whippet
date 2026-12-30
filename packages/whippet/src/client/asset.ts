/**
 * Server side of the browser runtime (decision 0191): bundles `src/client/index.ts` for the browser, names it by a
 * hash of its content and serves it under the plugin's `path`. This module runs on the server and is never part
 * of the bundle it builds.
 *
 * From source (development, tests, an app run without `whippet build`) the runtime is bundled in memory the first
 * time a page needs it. `whippet build` writes the bundle into the output (`_whippet/runtime.js`), because the
 * built server no longer has the sources next to it; a production server reads that file when it exists.
 */
import { join } from "node:path";

/** The runtime's file inside a build output, written by `whippet build`. */
export const RUNTIME_FILE = "_whippet/runtime.js";

/** The runtime's source entry, resolved next to this module. */
const ENTRY = join(import.meta.dir, "index.ts");

/**
 * The runtime's stylesheet (decision 0271), linked next to the script so it applies before the script runs. Live
 * roots and the compiler's wrappers take no box, as their inline `style` did before (0180), and `hidden` from
 * `show` wins over the page's own `display`. A file rather than an inline style, so a strict `style-src` works.
 */
export const RUNTIME_CSS =
  "[data-whippet],[data-w-wrap]{display:contents}[data-w-show][hidden]{display:none!important}";

/**
 * The first 16 hex digits of the SHA-256 of `text`: the name of a content-addressed file.
 *
 * @example
 * ```ts
 * contentHash("a { color: red }"); // sixteen hex characters
 * ```
 */
export function contentHash(text: string): string {
  return new Bun.CryptoHasher("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * Bundles the browser runtime: one minified ES module for browsers, with no dependencies (decision 0360).
 *
 * @example
 * ```ts
 * const code = await bundleRuntime();
 * ```
 */
export async function bundleRuntime(): Promise<string> {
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
    throw new Error(`whippet: could not bundle the browser runtime.\n${reasons}`);
  }
  return output.text();
}

/** The bundle and the URL it is served at. */
interface Runtime {
  readonly code: string;
  readonly url: string;
}

/**
 * Options of {@link createRuntimeAsset}.
 *
 * @example
 * ```ts
 * const options: RuntimeAssetOptions = { root: "/repo/site", production: false, path: "/_whippet" };
 * ```
 */
export interface RuntimeAssetOptions {
  /** The plugin's root: a build output keeps the runtime at `<root>/_whippet/runtime.js`. */
  readonly root: string;
  /** Read the build's runtime file when it exists, instead of bundling from source. */
  readonly production: boolean;
  /** The plugin's `path`; the runtime is served at `<path>/runtime/<hash>.js`. */
  readonly path: string;
}

/** The runtime of one plugin: the tags that load it and the handler that serves it. */
export interface RuntimeAsset {
  /** `<script type="module" src="…">` for the head of a page with a live component. */
  readonly script: () => Promise<string>;
  /** `<link rel="stylesheet" href="…">` for the runtime's stylesheet, {@link RUNTIME_CSS}. */
  readonly stylesheet: () => string;
  /** The script's URL, which pages' client bundles import (decision 0271). */
  readonly url: () => Promise<string>;
  /** Answers `GET <path>/runtime/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

/**
 * Creates the runtime asset of a plugin. Nothing is bundled or read until the first live page or runtime request.
 *
 * @example
 * ```ts
 * const runtime = createRuntimeAsset({ root, production: false, path: "/_whippet" });
 * const tag = await runtime.script(); // '<script type="module" src="/_whippet/runtime/3f9a….js"></script>'
 * ```
 */
export function createRuntimeAsset(options: RuntimeAssetOptions): RuntimeAsset {
  const prefix = `${options.path}/runtime/`;
  let loading: Promise<Runtime> | null = null;
  const load = (): Promise<Runtime> => {
    if (loading === null) {
      loading = (async () => {
        const built = Bun.file(join(options.root, RUNTIME_FILE));
        const code = options.production && (await built.exists()) ? await built.text() : await bundleRuntime();
        return { code, url: `${prefix}${contentHash(code)}.js` };
      })();
      // A failed bundle is tried again on the next page, after the error reached the developer.
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  };

  const css = `${prefix}${contentHash(RUNTIME_CSS)}.css`;
  return {
    stylesheet: () => `<link rel="stylesheet" href="${css}">`,
    url: async () => (await load()).url,
    async script() {
      const { url } = await load();
      // The URL is the plugin path (checked at startup to be `[\w\-./]`) and hex, so it needs no escaping.
      return `<script type="module" src="${url}"></script>`;
    },
    async serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      const { pathname } = new URL(request.url);
      if (!pathname.startsWith(prefix)) return null;
      if (pathname === css) return asset(request, RUNTIME_CSS, "text/css; charset=utf-8");
      const runtime = await load();
      if (pathname !== runtime.url) return null;
      return asset(request, runtime.code, "text/javascript; charset=utf-8");
    },
  };
}

/**
 * Answers a request for a content-hashed file of the runtime: cached for a year, never sniffed.
 *
 * @example
 * ```ts
 * return asset(request, code, "text/javascript; charset=utf-8");
 * ```
 */
export function asset(request: Request, body: string, contentType: string): Response {
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "content-type": contentType,
      // The name is a hash of the content, so it never changes.
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
