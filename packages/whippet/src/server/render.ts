/**
 * Renders a page component, optionally inside a layout, and wraps the result in an HTML response.
 * Used by the Elysia plugin's `render`; kept free of Elysia so it can be tested and reused on its own.
 */
import type { Component, Context } from "../index";
import { isComponent, notAComponent } from "./component";
import { renderWithHead, type PageStyles } from "./head";

/**
 * A layout and its props. The page is passed to the layout as its default content (`@children`).
 *
 * @example
 * ```ts
 * const layout: LayoutCall<{ title: string }> = { component: AdminLayout, props: { title: "Users" } };
 * ```
 */
export interface LayoutCall<LayoutProps> {
  readonly component: Component<LayoutProps>;
  readonly props: LayoutProps;
}

/**
 * Renders `component` with `props`. With a layout, the page renders first and the layout receives it as
 * `@children`, so an error in the page never leaves a half-written layout behind. `@whippetHead` receives the
 * styles of both through `styles`, or one inline `<style>` without it (decision 0152).
 *
 * @example
 * ```ts
 * const html = await renderPage(Login, { error: null }, {});
 * const wrapped = await renderPage(Users, {}, ctx, { component: AdminLayout, props: { title: "Users", user } });
 * ```
 */
export async function renderPage<Props, LayoutProps>(
  component: Component<Props>,
  props: Props,
  context: Context,
  layout?: LayoutCall<LayoutProps>,
  styles?: PageStyles,
): Promise<string> {
  // Checked here because route code is plain TypeScript: a missing loader passes type checks.
  if (!isComponent(component)) throw notAComponent(component, "render()");
  if (layout && !isComponent(layout.component)) throw notAComponent(layout.component, "render() layout");
  const roots = layout ? [layout.component, component] : [component];
  return renderWithHead(roots, null, styles, async () => {
    const page = await component.render(props, { context });
    if (!layout) return page;
    return layout.component.render(layout.props, { children: () => Promise.resolve(page), context });
  });
}

/**
 * Wraps rendered HTML in a `Response` with `text/html; charset=utf-8`.
 *
 * @example
 * ```ts
 * return htmlResponse("<!doctype html><p>Hi</p>", 200);
 * ```
 */
export function htmlResponse(html: string, status = 200): Response {
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}
