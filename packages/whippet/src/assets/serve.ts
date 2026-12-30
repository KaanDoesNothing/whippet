/**
 * Serving imported assets under `<path>/assets/` (decisions 0371 and 0373). A request names a file only through
 * a content-hashed name the loader recorded or the build wrote; the name never holds a separator, so no request
 * reaches another file, and a source file that no module imported is never served.
 */
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { fileResponse } from "../server/cache";
import { ASSETS_DIR, parseAssetName } from "./names";
import { cachedVariant } from "./variants";
import { assetGraph, type AssetGraph } from "./value";

/** `Cache-Control` of assets in production: the name changes with the content, so a copy never goes stale. */
export const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * Options of {@link createAssetServer}.
 *
 * @example
 * ```ts
 * const options: AssetServerOptions = { root: "/repo/site", production: false, path: "/_whippet" };
 * ```
 */
export interface AssetServerOptions {
  /** The plugin root; a build output keeps its assets in `<root>/_whippet/assets`. */
  readonly root: string;
  /** Immutable caching, and files from the build output first. Development revalidates every time. */
  readonly production: boolean;
  /** The plugin's `path`; assets are served under `<path>/assets/`. */
  readonly path: string;
  /** The recorded asset files. Defaults to the loader's record of this process. */
  readonly graph?: AssetGraph;
  /** Compress SVG responses. Defaults to `true`. */
  readonly compress?: boolean;
}

/** Whether `path` is a regular file, not a link that could point elsewhere. */
async function isFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Creates the handler for asset requests. It answers `GET` and `HEAD` under `<path>/assets/` for names of the
 * build output (production) or of the loader's record, making resized copies on first request when there was no
 * build, and returns `null` for everything else.
 *
 * @example
 * ```ts
 * const serve = createAssetServer({ root, production: false, path: "/_whippet" });
 * app.onRequest(async ({ request }) => (await serve(request)) ?? undefined);
 * ```
 */
export function createAssetServer(options: AssetServerOptions): (request: Request) => Promise<Response | null> {
  const prefix = `${options.path.replace(/\/+$/, "")}/assets/`;
  const cacheControl = options.production ? IMMUTABLE : "no-cache";
  const built = join(options.root, ...ASSETS_DIR.split("/"));
  const cache = join(options.root, ".whippet", "assets");
  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(prefix)) return null;
    const name = pathname.slice(prefix.length);
    const parsed = parseAssetName(name);
    if (parsed === null) return null;
    const graph = options.graph ?? assetGraph();
    const record = graph.get(parsed.file);
    const respond = async (file: string): Promise<Response> => {
      const response = await fileResponse(request, file, {
        cacheControl,
        compress: options.compress ?? true,
        ...(record === undefined ? {} : { contentType: record.type }),
      });
      response.headers.set("x-content-type-options", "nosniff");
      return response;
    };
    if (options.production && (await isFile(join(built, name)))) return respond(join(built, name));
    if (record === undefined) return null;
    if (parsed.width !== null && !record.widths.includes(parsed.width)) return null;
    try {
      if (parsed.width === null) return await respond(record.source);
      return await respond(await cachedVariant(cache, parsed.file, record, parsed.width));
    } catch {
      // The imported file was moved or deleted since it loaded; a restart or reload records it again.
      return null;
    }
  };
}
