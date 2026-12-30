/**
 * `@whippetHead` (decision 0152). The head is written before the page body renders, but the page's styles are only
 * known once the page and its layouts are chosen, so `@whippetHead` writes a marker and the page renderer replaces
 * it afterwards. The marker is random per request, so no text in the page can forge it, and it only exists while
 * a page renderer runs: rendering a component on its own leaves `@whippetHead` empty, as before.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { collectStyles, styleElement } from "./styles";

/** The page being rendered: its marker, and whether a live component rendered in it (decision 0192). */
interface PageRender {
  readonly token: string;
  live: boolean;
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
   * live or client component (0192, 0271).
   */
  readonly live?: () => Promise<string>;
  /**
   * The script with the client modules of every component reachable from `roots`, or `""` when there are none
   * (decision 0271). Asked for on pages that rendered a client component or a live one.
   */
  readonly client?: (roots: readonly unknown[]) => Promise<string>;
  /** The navigation settings and script, added to every page when `navigation` is on (decision 0311). */
  readonly navigation?: () => Promise<string>;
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
  const state: PageRender = { token, live: false };
  const html = await marker.run(state, render);
  const at = html.indexOf(token);
  if (at === -1) return html;
  // A live component may show a client one after an action, so its page gets the bundle too. Escaped text cannot
  // hold `data-w-client="` (quotes are escaped), so only a real attribute (or raw HTML) asks for the bundle.
  const client =
    (state.live || html.includes(' data-w-client="')) && styles?.client !== undefined ? await styles.client(roots) : "";
  const runtime = (state.live || client !== "") && styles?.live !== undefined ? await styles.live() : "";
  const navigation = styles?.navigation === undefined ? "" : await styles.navigation();
  const content = tags + (await (styles ?? INLINE).head(roots, page)) + navigation + runtime + client;
  return html.slice(0, at) + content + html.slice(at + token.length).replaceAll(token, "");
}
