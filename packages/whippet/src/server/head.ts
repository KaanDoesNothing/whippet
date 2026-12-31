/**
 * `@whippetHead` (decision 0152). The head is written before the page body renders, but the page's styles are only
 * known once the page and its layouts are chosen, so `@whippetHead` writes a marker and the page renderer replaces
 * it afterwards. The marker is random per request, so no text in the page can forge it, and it only exists while
 * a page renderer runs: rendering a component on its own leaves `@whippetHead` empty, as before.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { payloadTag } from "./fetch";
import { SHELL_END, linkHeader, streamBody, streamCollector, type StreamChunk, type StreamRegistry } from "./stream";
import { collectStyles, styleElement } from "./styles";
import { cancelRequest, isCancelled, type CancelReason } from "./cancel";

/** The page being rendered: its marker, and whether a live component rendered in it (decision 0192). */
interface PageRender {
  readonly token: string;
  live: boolean;
  /** Components rendered by value, such as a Markdown entry's `entry.load()` (decision 0486). */
  readonly rendered: Set<unknown>;
  /** Collects the content of `@await` blocks when the page may stream (decision 0741); `null` waits for it. */
  readonly stream: StreamRegistry | null;
  /** The request's context, whose `signal` a stream that ends aborts (decision 0825); `null` without one. */
  readonly context: object | null;
}

const marker = new AsyncLocalStorage<PageRender>();

/**
 * Whether the request of the page being rendered was cancelled (decision 0825): a deferred load that fails then
 * failed because nobody waits for it, which is not worth a log record.
 *
 * @example
 * ```ts
 * const cancelled = pageCancelled();
 * if (!cancelled()) report(error);
 * ```
 */
export function pageCancelled(): () => boolean {
  const context = marker.getStore()?.context ?? null;
  return () => context !== null && isCancelled(context);
}

/**
 * Where `@await` blocks of the page being rendered register their content, or `null` when they must wait for it:
 * outside a page renderer, and on pages that do not stream (prerendering, cached pages, navigation fetches).
 *
 * @example
 * ```ts
 * const registry = streamRegistry();
 * ```
 */
export function streamRegistry(): StreamRegistry | null {
  return marker.getStore()?.stream ?? null;
}

/**
 * Output of `@whippetHead`: the current page's marker, or nothing outside a page renderer.
 *
 * @example
 * ```ts
 * $o += "<head>" + head() + "</head>";
 * ```
 */
export function head(): string {
  return marker.getStore()?.token ?? "";
}

const warned = new Set<string>();

/**
 * The development warning for a page whose live or client component cannot work because no `@whippetHead` links
 * the runtime (decision 0485). Once per page and process, so a busy page does not flood the console.
 *
 * @example
 * ```ts
 * warnMissingHead("/repo/site/app/pages/todos.whip");
 * ```
 */
export function warnMissingHead(
  page: string | null,
  warn: (message: string) => void = (message) => {
    console.warn(message);
  },
): void {
  const key = page ?? "";
  if (warned.has(key)) return;
  warned.add(key);
  warn(
    `whippet: ${page ?? "a page"} renders a live or client component, but neither it nor its layouts write ` +
      `@whippetHead, so the browser runtime is not linked and the component does nothing. Add @whippetHead inside ` +
      `head, usually in app/pages/_layout.whip.`,
  );
}

/**
 * Records a component the page rendered, so the client modules it reaches are in the page's bundle even when no
 * static import leads to it: a Markdown entry from `entry.load()` and the components its `::Name` lines use
 * (decision 0486). Outside a page renderer it does nothing.
 *
 * @example
 * ```ts
 * noteRendered(Body);
 * ```
 */
export function noteRendered(component: unknown): void {
  marker.getStore()?.rendered.add(component);
}

/**
 * Records that the page being rendered contains a live component, so its `@whippetHead` links the browser runtime
 * (decision 0192). The live server calls it when it renders a component root; outside a page renderer it does
 * nothing.
 *
 * @example
 * ```ts
 * useLiveRuntime();
 * return `<div data-whippet="${snapshot}" data-whippet-component="${id}">${html}</div>`;
 * ```
 */
export function useLiveRuntime(): void {
  const page = marker.getStore();
  if (page !== undefined) page.live = true;
}

/**
 * How a page's styles reach its head. The Elysia plugin passes one that knows the build's extracted stylesheets
 * and Tailwind; without it, styles are inlined in one `<style>` element.
 *
 * @example
 * ```ts
 * const styles: PageStyles = { head: (roots) => Promise.resolve(inlineStyles(roots)) };
 * ```
 */
export interface PageStyles {
  /**
   * The HTML that replaces `@whippetHead`. `roots` are the page's layouts, outermost first, then the page;
   * `page` is the page file for file routes, `null` for `render()` in a hand-written route.
   */
  readonly head: (roots: readonly unknown[], page: string | null) => Promise<string>;
  /**
   * The tags that load the browser runtime (its stylesheet and script), added after the styles on pages with a
   * live or client component (0192, 0271). `html` is the page, so the runtime can preload the chunks it needs
   * (decision 0612).
   */
  readonly live?: (html: string) => Promise<string>;
  /**
   * The script with the client modules of every component reachable from `roots`, or `""` when there are none
   * (decision 0271). Asked for on pages that rendered a client component or a live one.
   */
  readonly client?: (roots: readonly unknown[]) => Promise<string>;
  /**
   * The navigation settings and script, added to every page when `navigation` is on (decision 0311), with
   * preloads of the chunks the page's `html` needs (decision 0647).
   */
  readonly navigation?: (html: string) => Promise<string>;
  /** The push script, added after the runtime on pages with a listening live component (decision 0424). */
  readonly push?: () => Promise<string>;
  /** The toasts and shortcuts scripts the page's HTML needs, after the runtime (decision 0517). */
  readonly helpers?: (html: string) => Promise<string>;
  /** The app helpers' script, on pages whose HTML uses one (decision 0530). */
  readonly appHelpers?: (html: string) => Promise<string>;
  /** The config's `head` tags, from the project and its modules, added to every page (decision 0434). */
  readonly tags?: string;
  /**
   * Development only: called when a page with a live or client component has no `@whippetHead`, so the runtime
   * cannot be linked (decision 0485).
   */
  readonly missingHead?: (page: string | null) => void;
  /**
   * The tag of the script that moves streamed content into place (decision 0741). Pages stream only when it is
   * set; without it every `@await` block waits.
   */
  readonly stream?: string;
}

/**
 * The styles of `roots` in one `<style>` element, or `""` when they have none.
 *
 * @example
 * ```ts
 * inlineStyles([Layout, Page]); // "<style>.card[data-w-...] { ... }</style>"
 * ```
 */
export function inlineStyles(roots: readonly unknown[]): string {
  return styleElement(
    collectStyles(roots)
      .map((style) => style.css)
      .join("\n"),
  );
}

const INLINE: PageStyles = { head: (roots) => Promise.resolve(inlineStyles(roots)) };

/** The per-page parts of the head that depend on what the page rendered, in the order they are written. */
type HeadParts = readonly [
  navigation: string,
  runtime: string,
  push: string,
  helpers: string,
  appHelpers: string,
  client: string,
];

/** The parts of the head a page's `html` needs, from what rendered into `state`. */
async function headParts(
  html: string,
  state: PageRender,
  roots: readonly unknown[],
  styles: PageStyles | undefined,
): Promise<HeadParts> {
  // A live component may show a client one after an action, so its page gets the bundle too. Escaped text cannot
  // hold `data-w-client="` (quotes are escaped), so only a real attribute (or raw HTML) asks for the bundle.
  // With the components rendered by value, which no static import of the page reaches (decision 0486).
  const reachable = state.rendered.size === 0 ? roots : [...roots, ...state.rendered];
  const client =
    (state.live || html.includes(' data-w-client="')) && styles?.client !== undefined
      ? await styles.client(reachable)
      : "";
  const runtime = (state.live || client !== "") && styles?.live !== undefined ? await styles.live(html) : "";
  const navigation = styles?.navigation === undefined ? "" : await styles.navigation(html);
  // Only a live root writes `data-w-listen="`; escaped text cannot hold the quote (decision 0424).
  const push =
    runtime !== "" && html.includes(' data-w-listen="') && styles?.push !== undefined ? await styles.push() : "";
  const helpers = styles?.helpers === undefined ? "" : await styles.helpers(html);
  const appHelpers = styles?.appHelpers === undefined ? "" : await styles.appHelpers(html);
  return [navigation, runtime, push, helpers, appHelpers, client];
}

/**
 * A rendered page: the whole HTML, or a stream of it, and the `Link` header announcing what its head loads
 * (decision 0742).
 *
 * @example
 * ```ts
 * const { body, links } = await renderPageOutput([Page], null, styles, render, "", true);
 * ```
 */
export interface PageOutput {
  /** The page; a stream when it has `@await` blocks still loading and may stream. */
  readonly body: string | ReadableStream<Uint8Array>;
  /** The `Link` header value, or `""`. */
  readonly links: string;
}

/** Puts each chunk's content between its block's markers, for a page that cannot stream after all. */
function inlineChunks(html: string, chunks: readonly StreamChunk[]): string {
  let out = html;
  for (const chunk of chunks) {
    const open = `<!--w:d:${chunk.id}-->`;
    const close = `<!--/w:d:${chunk.id}-->`;
    const start = out.indexOf(open);
    const end = out.indexOf(close, start);
    // `inOrder` only yields a chunk whose markers are already in the page.
    out = out.slice(0, start) + chunk.html + out.slice(end + close.length);
  }
  return out;
}

/**
 * Chunks in an order the browser can place: a chunk waits until the markers it fills have been sent, in the shell
 * or in an earlier chunk, because an `@await` inside deferred content may finish before the content around it.
 */
async function* inOrder(shell: string, chunks: AsyncGenerator<StreamChunk>): AsyncGenerator<StreamChunk> {
  let known = shell;
  let held: StreamChunk[] = [];
  for await (const chunk of chunks) {
    held.push(chunk);
    let placed = true;
    while (placed) {
      placed = false;
      const waiting: StreamChunk[] = [];
      for (const candidate of held) {
        if (known.includes(`<!--w:d:${candidate.id}-->`)) {
          known += candidate.html;
          placed = true;
          yield candidate;
        } else waiting.push(candidate);
      }
      held = waiting;
    }
  }
}

/**
 * Renders a page and fills its `@whippetHead`, like {@link renderWithHead}. With `stream` and a `stream` script in
 * `styles`, `@await` blocks render their `@pending` content and the page comes back as a stream: the shell first,
 * then each block's content as it is ready, then the scripts the late content needs and the end of the document
 * (decision 0741). A page without `@whippetHead` cannot link the script, so its blocks are filled in before it is
 * sent. With the request's `context`, a stream that is cancelled or ends aborts its `ctx.signal` (decision 0825).
 *
 * @example
 * ```ts
 * const output = await renderPageOutput([Layout, Page], file, styles, render, tags, true, ctx);
 * ```
 */
export async function renderPageOutput(
  roots: readonly unknown[],
  page: string | null,
  styles: PageStyles | undefined,
  render: () => Promise<string>,
  tags: string,
  stream: boolean,
  context?: object,
): Promise<PageOutput> {
  const token = `<!--whippet-head-${crypto.randomUUID()}-->`;
  const collector = stream && styles?.stream !== undefined ? streamCollector() : null;
  const state: PageRender = {
    token,
    live: false,
    rendered: new Set(),
    stream: collector?.registry ?? null,
    context: context ?? null,
  };
  let rendered = await marker.run(state, render);
  const streaming = collector !== null && collector.size() > 0;
  const noHead = !rendered.includes(token);
  if (noHead && streaming) {
    // Filled in here, before the payload tag, so the payload holds the `fetch` lines of the late content too.
    const chunks: StreamChunk[] = [];
    for await (const chunk of inOrder(rendered, collector.drain())) chunks.push(chunk);
    rendered = inlineChunks(rendered, chunks);
  }
  // The fetch payload goes at the end of the body, which smooth navigation replaces (decision 0503).
  const payload = payloadTag();
  const end = payload === "" ? -1 : rendered.lastIndexOf("</body>");
  const html =
    payload === ""
      ? rendered
      : end === -1
        ? rendered + payload
        : rendered.slice(0, end) + payload + rendered.slice(end);
  if (noHead) {
    if (state.live || html.includes(' data-w-client="')) styles?.missingHead?.(page);
    return { body: html, links: "" };
  }
  const at = html.indexOf(token);
  const parts = await headParts(html, state, roots, styles);
  const content =
    tags +
    (styles?.tags ?? "") +
    (await (styles ?? INLINE).head(roots, page)) +
    (streaming ? (styles?.stream ?? "") : "") +
    parts.join("");
  const filled = html.slice(0, at) + content + html.slice(at + token.length).replaceAll(token, "");
  const links = linkHeader(content);
  if (!streaming) return { body: filled, links };
  const bodyEnd = filled.lastIndexOf("</body>");
  const split = bodyEnd === -1 ? filled.length : bodyEnd;
  const shell = filled.slice(0, split);
  const tail = async (sent: readonly StreamChunk[]): Promise<string> => {
    // The late content may hold a live or client component or a helper the shell did not have. Their tags are
    // module scripts and stylesheets, which the browser loads once however often they appear. The navigation part
    // is left alone: it holds the navigation settings, which must stay one element.
    const after = await headParts(html + sent.map((chunk) => chunk.html).join(""), state, roots, styles);
    const extra = after.filter((part, index) => index > 0 && part !== "" && part !== parts[index]).join("");
    return extra + filled.slice(split);
  };
  // The comment after the shell tells smooth navigation it can swap the page in now (decision 0775).
  // When the stream stops or ends, loads still running are for nobody: `ctx.signal` tells them (decision 0825).
  const ended =
    context === undefined
      ? undefined
      : (why: CancelReason) => {
          cancelRequest(context, why);
        };
  return { body: streamBody(shell + SHELL_END, inOrder(shell, collector.drain()), tail, ended), links };
}

/**
 * Renders a page and fills its `@whippetHead` with `tags` (a file route's description, canonical link and Open
 * Graph tags, decision 0214) and the page's styles. Only the first marker is filled; a second `@whippetHead`
 * writes nothing. `@await` blocks wait for their content.
 *
 * @example
 * ```ts
 * const html = await renderWithHead([Layout, Page], null, undefined, () => Page.render({}, { context }));
 * ```
 */
export async function renderWithHead(
  roots: readonly unknown[],
  page: string | null,
  styles: PageStyles | undefined,
  render: () => Promise<string>,
  tags = "",
): Promise<string> {
  const { body } = await renderPageOutput(roots, page, styles, render, tags, false);
  // Without `stream` nothing registers deferred content, so the body is the whole page as text.
  return typeof body === "string" ? body : new Response(body).text();
}
