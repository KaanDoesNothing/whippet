/**
 * Serves the script that places streamed content (decision 0741) at `<path>/stream/<hash>.js`. It is the source of
 * `placeStreamed` called on `document`, a few hundred bytes, so it needs no bundling and works the same in
 * development, after `whippet build`, in a compiled binary and with Vite.
 */
import { asset, contentHash } from "../client/asset";
import { placeStreamed } from "../client/stream";

/** The stream script of one plugin: the tag a streamed page's head gets and the handler that serves it. */
export interface StreamScript {
  /** `<script async src="…"></script>`. */
  readonly tag: string;
  /** Answers `GET <path>/stream/<hash>.js`, or returns `null` for any other request. */
  readonly serve: (request: Request) => Response | null;
}

/**
 * The stream script under the plugin's `path`.
 *
 * @example
 * ```ts
 * const stream = streamScript("/_whippet");
 * stream.tag; // '<script async src="/_whippet/stream/1a2b3c4d5e6f7a8b.js"></script>'
 * ```
 */
export function streamScript(path: string): StreamScript {
  const code = `(${placeStreamed.toString()})(document);`;
  const url = `${path}/stream/${contentHash(code)}.js`;
  return {
    // `async`: it runs as soon as it arrives, while the rest of the page is still streaming. The path is checked
    // at startup to be `[\w\-./]` and the hash is hex, so the URL needs no escaping.
    tag: `<script async src="${url}"></script>`,
    serve(request) {
      if (request.method !== "GET" && request.method !== "HEAD") return null;
      return new URL(request.url).pathname === url ? asset(request, code, "text/javascript; charset=utf-8") : null;
    },
  };
}
