/**
 * Server side of the push script (decision 0424): bundles `src/client/push/entry.ts` for the browser and serves
 * it at `<path>/push/<hash>.js`. `@whippetHead` links it only on pages whose HTML has a listening live root, so
 * the runtime every live page loads does not grow by the stream client. `whippet build` writes the bundle to
 * `_whippet/push.js`, which a production server reads.
 */
import { join } from "node:path";
import { asset, contentHash } from "../client/asset";

/** The push script's file inside a build output, written by `whippet build`. */
export const PUSH_FILE = "_whippet/push.js";

const ENTRY = join(import.meta.dir, "..", "client", "push", "entry.ts");

/**
 * Bundles the push script: one minified ES module for browsers, without the live runtime.
 *
 * @example
 * ```ts
 * const code = await bundlePush();
 * ```
 */
export async function bundlePush(): Promise<string> {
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
    throw new Error(`whippet: could not bundle the push script.\n${reasons}`);
  }
  return output.text();
}

/**
 * Options of {@link createPushAsset}.
 *
 * @example
 * ```ts
 * const options: PushAssetOptions = { root: "/repo/site", production: false, path: "/_whippet" };
 * ```
 */
export interface PushAssetOptions {
  /** The plugin's root: a build output keeps the script at `<root>/_whippet/push.js`. */
  readonly root: string;
  /** Read the build's file when it exists, instead of bundling from source. */
  readonly production: boolean;
  /** The plugin's `path`. */
  readonly path: string;
}

/** The push script of one plugin: the tag that loads it and the handler that serves it. */
export interface PushAsset {
  /** `<script type="module" src="…">` for the head of a page with a listening component. */
  readonly script: () => Promise<string>;
  /** Answers `GET <path>/push/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Promise<Response | null>;
}

/**
 * Creates the push script asset of a plugin. Nothing is bundled or read until the first page that needs it.
 *
 * @example
 * ```ts
 * const push = createPushAsset({ root, production, path: "/_whippet" });
 * const tag = await push.script();
 * ```
 */
export function createPushAsset(options: PushAssetOptions): PushAsset {
  const prefix = `${options.path}/push/`;
  let loading: Promise<{ readonly code: string; readonly url: string }> | null = null;
  const load = () => {
    if (loading === null) {
      loading = (async () => {
        const built = Bun.file(join(options.root, PUSH_FILE));
        const code = options.production && (await built.exists()) ? await built.text() : await bundlePush();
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
    async script() {
      const { url } = await load();
      // The URL is the plugin path (checked at startup to be `[\w\-./]`) and hex, so it needs no escaping.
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
