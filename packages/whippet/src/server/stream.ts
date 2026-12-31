/**
 * Streamed pages (decision 0741): the shell of a page goes out at once, and the content of each `@await` block
 * follows in the same response, as `<template data-w-chunk="id">` at the end of the body. A small script linked
 * from the head moves each chunk into its place between the block's markers; without scripts the `@pending`
 * content stays and the layout is unchanged, because templates are never shown.
 */
import { escape } from "./escape";

/**
 * The comment that ends a streamed page's shell (decision 0775). Smooth navigation swaps in what came before it at
 * once and reads the chunks after it as they arrive; a full load ignores it.
 */
export const SHELL_END = "<!--w:s-->";

/**
 * The response header of a streamed page (decision 0775), so smooth navigation reads only those piece by piece and
 * every other page as before.
 */
export const STREAM_HEADER = "x-whippet-stream";

/** Collects the deferred content of one page while it renders. */
export interface StreamRegistry {
  /**
   * Registers content that is still rendering and returns the id of its markers. `data` is called once the content
   * is ready and returns the `fetch` payload it added, as JSON, or `""` (decision 0776).
   */
  add(content: Promise<string>, data?: () => string): string;
}

/** A finished piece of deferred content. */
export interface StreamChunk {
  readonly id: string;
  readonly html: string;
  /** The `fetch` payload entries the content added, as JSON (decision 0776); absent for none. */
  readonly data?: string;
}

/** A registry and the way to read what it collected, in the order it becomes ready. */
export interface StreamCollector {
  readonly registry: StreamRegistry;
  /** How many blocks are registered and not yet read. */
  readonly size: () => number;
  /** Yields each chunk as soon as it is ready, including chunks registered by other chunks, until none is left. */
  readonly drain: () => AsyncGenerator<StreamChunk>;
}

/**
 * A new collector for one page.
 *
 * @example
 * ```ts
 * const { registry, drain } = streamCollector();
 * registry.add(Promise.resolve("<p>Hi</p>")); // "1"
 * for await (const chunk of drain()) console.log(chunk.id, chunk.html);
 * ```
 */
export function streamCollector(): StreamCollector {
  let next = 0;
  const waiting = new Map<string, Promise<StreamChunk>>();
  return {
    registry: {
      add(content, data) {
        next += 1;
        const id = String(next);
        waiting.set(
          id,
          content.then((html) => {
            const json = data?.() ?? "";
            return json === "" ? { id, html } : { id, html, data: json };
          }),
        );
        return id;
      },
    },
    size: () => waiting.size,
    async *drain() {
      while (waiting.size > 0) {
        const chunk = await Promise.race(waiting.values());
        waiting.delete(chunk.id);
        yield chunk;
      }
    },
  };
}

/**
 * The HTML of one chunk. The comment after the template tells the script that the template is complete: the
 * browser may run scripts while it is still parsing the template's content. The `fetch` payload the content added
 * goes in `data-w-data`, merged into the page's payload before the content is placed (decision 0776).
 *
 * @example
 * ```ts
 * chunkHtml({ id: "1", html: "<p>Hi</p>" }); // '<template data-w-chunk="1"><p>Hi</p></template><!--w:c-->'
 * ```
 */
export function chunkHtml(chunk: StreamChunk): string {
  // The id is a number this module made, so it needs no escaping.
  const data = chunk.data === undefined ? "" : ` data-w-data="${escape(chunk.data)}"`;
  return `<template data-w-chunk="${chunk.id}"${data}>${chunk.html}</template><!--w:c-->`;
}

/** Bodies of streamed pages, so compression knows to flush after every chunk instead of reading the whole body. */
const streamed = new WeakSet<ReadableStream<Uint8Array>>();

/**
 * Whether a response body is a streamed page.
 *
 * @example
 * ```ts
 * if (response.body !== null && isStreamedBody(response.body)) return compressStream(request, response);
 * ```
 */
export function isStreamedBody(body: ReadableStream<Uint8Array>): boolean {
  return streamed.has(body);
}

/**
 * Marks a body as a streamed page.
 *
 * @example
 * ```ts
 * const body = markStreamed(new ReadableStream({ ... }));
 * ```
 */
export function markStreamed(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  streamed.add(body);
  return body;
}

/**
 * The body of a streamed page: `head` (the shell up to its `</body>`), each chunk as it is ready, then `tail()`
 * (the scripts the chunks need and the end of the document). A visitor who leaves (or a prefetch that is let go)
 * stops the stream; their chunks are dropped. `ended` hears why the stream is over: `stopped` when it was
 * cancelled, `complete` once the tail is written (decision 0825).
 *
 * @example
 * ```ts
 * const body = streamBody(shellHead, collector.drain(), async () => "</body></html>", (why) => console.log(why));
 * ```
 */
export function streamBody(
  head: string,
  chunks: AsyncGenerator<StreamChunk>,
  tail: (sent: readonly StreamChunk[]) => Promise<string>,
  ended?: (why: "stopped" | "complete") => void,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const sent: StreamChunk[] = [];
  let cancelled = false;
  return markStreamed(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(head));
      },
      async pull(controller) {
        const next = await chunks.next();
        // The visitor left while this chunk rendered: nothing more is written, not even the tail (decision 0802).
        if (cancelled) return;
        if (next.done === true) {
          controller.enqueue(encoder.encode(await tail(sent)));
          controller.close();
          // Every block was sent; a deferred load that no block awaited is still running for nobody.
          ended?.("complete");
          return;
        }
        sent.push(next.value);
        controller.enqueue(encoder.encode(chunkHtml(next.value)));
      },
      cancel() {
        // Ends the generator once its pending chunk settles; nothing waits for that, the visitor is gone. Loads
        // still running are told through `ctx.signal`; one that ignores it finishes and is dropped (0802, 0825).
        cancelled = true;
        ended?.("stopped");
        void chunks.return(undefined);
      },
    }),
  );
}

/** Crawlers and link previews read the first answer only, so they get every page whole. */
const CRAWLER = /bot\b|crawl|spider|slurp|facebookexternalhit|embedly|preview/i;

/**
 * Whether a page request may be answered as a stream (decision 0741). Not for `HEAD`, prerendering, crawlers and
 * link previews: they all want the page whole. Smooth navigation reads streams as they arrive (decision 0775).
 *
 * @example
 * ```ts
 * mayStream(new Request("http://x/", { headers: { "x-whippet-prerender": "1" } })); // false
 * ```
 */
export function mayStream(request: Request): boolean {
  if (request.method !== "GET") return false;
  const headers = request.headers;
  if (headers.has("x-whippet-prerender")) return false;
  return !CRAWLER.test(headers.get("user-agent") ?? "");
}

/** Tags in a page's head that `Link` headers can announce before the page arrives. */
const TAG = /<(link|script)\b([^>]*)>/gi;
const ATTRIBUTE = /([\w:-]+)\s*=\s*"([^"]*)"/g;

/** The most `Link` entries a response gets: a long header is dropped by some proxies. */
const MAX_LINKS = 12;

function attributesOf(source: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of source.matchAll(ATTRIBUTE)) found.set((match[1] ?? "").toLowerCase(), match[2] ?? "");
  return found;
}

/** The `Link` entry of one head tag, or `null` for tags worth nothing early (inline, icons, other origins). */
function linkOf(tag: string, source: string): string | null {
  const attributes = attributesOf(source);
  const url = tag === "script" ? attributes.get("src") : attributes.get("href");
  // Only paths of this site: a URL with `;`, `,` or `>` would break the header's syntax.
  if (url === undefined || !url.startsWith("/") || url.startsWith("//") || /[;,<>\s]/.test(url)) return null;
  if (tag === "script") {
    return attributes.get("type") === "module" ? `<${url}>; rel=modulepreload` : `<${url}>; rel=preload; as=script`;
  }
  const rel = (attributes.get("rel") ?? "").toLowerCase();
  if (rel === "stylesheet") return `<${url}>; rel=preload; as=style`;
  if (rel === "modulepreload") return `<${url}>; rel=modulepreload`;
  if (rel === "preload") {
    const as = attributes.get("as");
    if (as === undefined || !/^(?:style|script|font|image|fetch)$/.test(as)) return null;
    // Fonts are always fetched in CORS mode, so their preload must say so or the browser fetches them twice.
    const cors = as === "font" || /\scrossorigin\b/i.test(source) ? "; crossorigin" : "";
    return `<${url}>; rel=preload; as=${as}${cors}`;
  }
  return null;
}

/**
 * The `Link` header value announcing the stylesheets, scripts and fonts a page's head loads (decision 0742), or
 * `""` for none. A CDN that supports early hints turns it into a `103 Early Hints` answer.
 *
 * @example
 * ```ts
 * linkHeader('<link rel="stylesheet" href="/_whippet/styles/ab.css">'); // "</_whippet/styles/ab.css>; rel=preload; as=style"
 * ```
 */
export function linkHeader(head: string): string {
  const links: string[] = [];
  for (const match of head.matchAll(TAG)) {
    const link = linkOf((match[1] ?? "").toLowerCase(), match[2] ?? "");
    if (link !== null && !links.includes(link)) links.push(link);
    if (links.length === MAX_LINKS) break;
  }
  return links.join(", ");
}
