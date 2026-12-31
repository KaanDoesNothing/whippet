/**
 * `@whippetHead` (decision 0152). The head is written before the page body renders, but the page's styles are only
 * known once the page and its layouts are chosen, so `@whippetHead` writes a marker and the page renderer replaces
 * it afterwards. The marker is random per request, so no text in the page can forge it, and it only exists while
 * a page renderer runs: rendering a component on its own leaves `@whippetHead` empty, as before.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { payloadTag } from "./fetch";
import { collectStyles, styleElement } from "./styles";

/** The page being rendered: its marker, and whether a live component rendered in it (decision 0192). */
interface PageRender {
  readonly token: string;
  live: boolean;
  /** Components rendered by value, such as a Markdown entry's `entry.load()` (decision 0486). */
  readonly rendered: Set<unknown>;
}

const marker = new AsyncLocalStorage<PageRender>();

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

/**
 * Renders a page and fills its `@whippetHead` with `tags` (a file route's description, canonical link and Open
 * Graph tags, decision 0214) and the page's styles. Only the first marker is filled; a second `@whippetHead`
 * writes nothing.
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
  const token = `<!--whippet-head-${crypto.randomUUID()}-->`;
  const state: PageRender = { token, live: false, rendered: new Set() };
  const rendered = await marker.run(state, render);
  // The fetch payload goes at the end of the body, which smooth navigation replaces (decision 0503).
  const payload = payloadTag();
  const end = payload === "" ? -1 : rendered.lastIndexOf("</body>");
  const html =
    payload === ""
      ? rendered
      : end === -1
        ? rendered + payload
        : rendered.slice(0, end) + payload + rendered.slice(end);
  const at = html.indexOf(token);
  if (at === -1) {
    if (state.live || html.includes(' data-w-client="')) styles?.missingHead?.(page);
    return html;
  }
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
  const content =
    tags +
    (styles?.tags ?? "") +
    (await (styles ?? INLINE).head(roots, page)) +
    navigation +
    runtime +
    push +
    helpers +
    appHelpers +
    client;
  return html.slice(0, at) + content + html.slice(at + token.length).replaceAll(token, "");
}
