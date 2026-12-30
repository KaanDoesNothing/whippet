/**
 * `@whippetHead` (decision 0152). The head is written before the page body renders, but the page's styles are only
 * known once the page and its layouts are chosen, so `@whippetHead` writes a marker and the page renderer replaces
 * it afterwards. The marker is random per request, so no text in the page can forge it, and it only exists while
 * a page renderer runs: rendering a component on its own leaves `@whippetHead` empty, as before.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { collectStyles, styleElement } from "./styles";

const marker = new AsyncLocalStorage<string>();

/**
 * Output of `@whippetHead`: the current page's marker, or nothing outside a page renderer.
 *
 * @example
 * ```ts
 * $o += "<head>" + head() + "</head>";
 * ```
 */
export function head(): string {
  return marker.getStore() ?? "";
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
 * Renders a page and fills its `@whippetHead` with the page's styles. Only the first marker is filled; a second
 * `@whippetHead` writes nothing.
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
): Promise<string> {
  const token = `<!--whippet-head-${crypto.randomUUID()}-->`;
  const html = await marker.run(token, render);
  const at = html.indexOf(token);
  if (at === -1) return html;
  const content = await (styles ?? INLINE).head(roots, page);
  return html.slice(0, at) + content + html.slice(at + token.length).replaceAll(token, "");
}
