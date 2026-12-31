/**
 * The late content of a streamed page reached by smooth navigation (decision 0775), a chunk of the navigation script
 * (decision 0647) loaded only when a navigation meets a streamed page. The shell is already on screen; this reads the
 * rest of the response as it arrives and places each block's content the way the stream script does on a full load,
 * with the same function (`placeStreamed`), so live and client components in it start and its `fetch` results
 * hydrate (decision 0776).
 */
import { placeStreamed } from "../stream";

/** The comment after a streamed page's shell; `SHELL_END` in `server/stream.ts`. */
const SHELL_END = "<!--w:s-->";
/** The comment after each complete chunk; `chunkHtml` in `server/stream.ts` writes it. */
const CHUNK_END = "<!--w:c-->";
/** The body's attribute while late content arrives; `keep` in `./navigate.ts` reads it. */
const STREAMING = "data-w-streaming";

/**
 * The part of a streamed page after its shell: the text read so far, the reader for the rest, and {@link streamLate}
 * bound to them, so the navigation script places it without loading this chunk again.
 *
 * @example
 * ```ts
 * await rest.place(() => controller === owner, owner.signal, runnable);
 * ```
 */
export interface Rest {
  readonly text: string;
  readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  readonly decoder: TextDecoder;
  readonly place: (
    current: () => boolean,
    signal: AbortSignal,
    runnable: (script: HTMLScriptElement) => HTMLScriptElement,
  ) => Promise<void>;
}

/**
 * Reads `response` up to the end of a streamed page's shell, or whole when the comment never comes.
 *
 * @example
 * ```ts
 * const { html, rest } = await readShell(response);
 * ```
 */
export async function readShell(response: Response): Promise<{ html: string; rest: Rest | null }> {
  if (response.body === null) return { html: "", rest: null };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { html: text + decoder.decode(), rest: null };
    // Only the new text, and the end of the old in case the comment was split, is searched again.
    const from = Math.max(0, text.length - SHELL_END.length);
    text += decoder.decode(value, { stream: true });
    const at = text.indexOf(SHELL_END, from);
    if (at !== -1) {
      const rest: Rest = {
        text: text.slice(at + SHELL_END.length),
        reader,
        decoder,
        place: (current, signal, runnable) => streamLate(rest, current, signal, runnable),
      };
      return { html: text.slice(0, at), rest };
    }
  }
}

/**
 * Splits streamed text into the complete chunks at its start and the text after the last of them, which is still
 * arriving.
 *
 * @example
 * ```ts
 * completeChunks('<template data-w-chunk="1">a</template><!--w:c--><template'); // ['<template …<!--w:c-->', "<template"]
 * ```
 */
export function completeChunks(text: string): readonly [string, string] {
  const at = text.lastIndexOf(CHUNK_END);
  if (at === -1) return ["", text];
  const end = at + CHUNK_END.length;
  return [text.slice(0, end), text.slice(end)];
}

/** Adds parsed late HTML to the page: chunk templates, and the scripts and stylesheets the late content needs. */
function add(html: string, runnable: (script: HTMLScriptElement) => HTMLScriptElement): void {
  if (html.trim() === "") return;
  const parsed = new DOMParser().parseFromString(html, "text/html");
  // A template, script or link at the start of a document is parsed into its head; the rest goes into its body.
  for (const element of [...parsed.head.children, ...parsed.body.children]) {
    document.body.append(element instanceof HTMLScriptElement ? runnable(element) : document.importNode(element, true));
  }
  placeStreamed(document);
}

/**
 * Reads `rest` to its end and places each chunk as soon as it is complete. Stops, cancelling the response, as soon
 * as `current()` is false or `signal` aborts: a newer navigation owns the page then, and a chunk of this one must
 * never land in it. `runnable` makes a parsed script run when inserted (the swap's own helper).
 *
 * @example
 * ```ts
 * await streamLate(outcome.rest, () => controller === owner, owner.signal, runnable);
 * ```
 */
export async function streamLate(
  rest: Rest,
  current: () => boolean,
  signal: AbortSignal,
  runnable: (script: HTMLScriptElement) => HTMLScriptElement,
): Promise<void> {
  const { reader, decoder } = rest;
  const stop = () => {
    reader.cancel().catch(() => undefined);
  };
  // A prefetched response was fetched without the navigation's signal; it is cancelled here instead.
  signal.addEventListener("abort", stop, { once: true });
  let text = rest.text;
  // Marks the body until the end: navigation keeps no copy of it for back and forward meanwhile. A page left
  // before its end keeps the mark until the next page's body replaces it.
  const body = document.body;
  if (current()) body.setAttribute(STREAMING, "");
  try {
    for (;;) {
      const [complete, after] = completeChunks(text);
      if (!current()) {
        stop();
        return;
      }
      add(complete, runnable);
      text = after;
      const { done, value } = await reader.read();
      if (done) {
        // The scripts the late content needs and the end of the document.
        if (current()) {
          add(text + decoder.decode(), runnable);
          body.removeAttribute(STREAMING);
        }
        return;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    // An abort is a newer navigation's doing. A connection that broke leaves blocks pending: the page loads fully,
    // as the address bar already shows it, which is what a full load that broke would need too.
    if (!current()) return;
    console.error("[whippet] the rest of the page could not be read, loading it fully:", error);
    location.reload();
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
