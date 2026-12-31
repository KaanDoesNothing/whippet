/**
 * Server rendering in a Vite app (decision 0474): a component rendered to HTML with the styles of everything it
 * reaches, for a server that is not the Whippet Elysia plugin. Sessions, live components and `@route` loads need
 * the plugin and are not available here.
 */
import type { Component } from "../index";
import { runtimeConfig } from "../runtime-config";
import { disabledSession } from "../session/handle";
import { storage } from "../storage/registry";
import { collectStyles, styleElement } from "../server/styles";

/**
 * Options of {@link render}.
 *
 * @example
 * ```ts
 * const options: RenderOptions = { context: { user: null } };
 * ```
 */
export interface RenderOptions {
  /** The app's per-request values, `ctx` in templates. */
  readonly context?: Readonly<Record<string, unknown>>;
}

/**
 * A rendered component.
 *
 * @example
 * ```ts
 * const result: RenderResult = { html: "<h1>Hi</h1>", css: "h1[data-w-1a2b] { color: teal }", head: "<style>…</style>" };
 * ```
 */
export interface RenderResult {
  /** The component's HTML. */
  readonly html: string;
  /** The CSS of the component and every component and stylesheet it imports, in page order (decision 0152). */
  readonly css: string;
  /** {@link css} as a `<style>` element for the page head, or `""`. */
  readonly head: string;
}

function contextOf(values: Readonly<Record<string, unknown>>): object {
  // The same prototype-free shape the plugin gives contexts, with `session`, `config` and `storage` hidden.
  const context: object = Object.assign(Object.create(null) as object, values);
  Object.defineProperty(context, "session", { value: disabledSession("/login"), enumerable: false });
  Object.defineProperty(context, "config", { value: runtimeConfig(), enumerable: false });
  Object.defineProperty(context, "storage", { value: storage(), enumerable: false });
  return context;
}

/**
 * Renders a compiled component to HTML and collects its styles, for an app that serves pages itself.
 *
 * @example
 * ```ts
 * import { render } from "whippet-lang/vite";
 * import Home from "./pages/Home.whip";
 *
 * const { html, head } = await render(Home, { name: "Ada" });
 * const page = template.replace("<!--app-head-->", head).replace("<!--app-html-->", html);
 * ```
 */
export async function render<Props>(
  component: Component<Props>,
  props: Props,
  options: RenderOptions = {},
): Promise<RenderResult> {
  const html = await component.render(props, { context: contextOf(options.context ?? {}), children: null, slots: {} });
  const css = collectStyles([component])
    .map((style) => style.css)
    .join("\n");
  return { html, css, head: styleElement(css) };
}
