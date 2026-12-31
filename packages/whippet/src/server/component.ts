/**
 * The shape of a compiled component and the helpers its `render` uses for composition (decision 0003).
 */

import { noteRendered } from "./head";
import { collected, type Collector, type PartMap } from "./parts";
import type { StyleNode } from "./styles";
import { traceComponent } from "../devtools/trace";
import { registerLive } from "../live/registry";
import { renderLive } from "../live/render";
import type { LiveDefinition } from "../live/types";

/**
 * Rendered content passed to a component: default content (`@children`) or a named slot (`@render`). `depth` is the
 * number of browser roots around the place it is rendered (decision 0672); `collect` is set while a compound
 * component reads the parts in it (decision 0690).
 *
 * @example
 * ```ts
 * const children: Content = () => Promise.resolve("<p>Inside</p>");
 * ```
 */
export type Content = (depth?: number, collect?: Collector) => Promise<string>;

/** What a component's `render` receives besides its props. */
export interface RenderContext {
  /** Default content from the caller, or `null`. */
  readonly children: Content | null;
  /** Named slots from the caller. Read them with {@link slot}, never by property access. */
  readonly slots: Readonly<Record<string, Content>>;
  /** Per-request data from the plugin's `context` option, passed unchanged to nested components. */
  readonly context: unknown;
  /** What the page's own `@route` section loaded; set by the router for pages and layouts only. */
  readonly route?: unknown;
  /** The number of browser roots around this component (decision 0672); absent at the top. */
  readonly depth?: number;
}

/**
 * Options for {@link Component.render}. Everything is optional.
 *
 * @example
 * ```ts
 * const options: ComponentRenderOptions = { slots: { footer: () => Promise.resolve("<p>Bye</p>") } };
 * ```
 */
export interface RenderOptions {
  readonly children?: Content | null;
  readonly slots?: Readonly<Record<string, Content>>;
  readonly context?: unknown;
  /** The result of the component's `@route` section. Never passed on to nested components. */
  readonly route?: unknown;
  /** The number of browser roots around the call (decision 0672). Compiled calls pass it. */
  readonly depth?: number;
}

const BRAND: unique symbol = Symbol.for("whippet.component");

/**
 * A compiled `.whip` component.
 *
 * @example
 * ```ts
 * import Login from "./views/Login.whip";
 * const html = await Login.render({ error: null }, { context: { user: null } });
 * ```
 */
export interface Component<Props, Parts = unknown> {
  readonly [BRAND]: true;
  /** The component name, from the file name or the `@component` declaration. */
  readonly name: string;
  /** Stable id: the project-relative path without extension; local components add `#Name`. */
  readonly id: string;
  /** Renders the component to an HTML string. */
  readonly render: (props: Props, options?: RenderOptions) => Promise<string>;
  /** Its `@style` CSS and the imports that may carry styles (decision 0151); absent when it has neither. */
  readonly styles?: StyleNode;
  /** Present on a live component (`@server`, decision 0170); its `render` then runs through the live server. */
  readonly live?: LiveDefinition;
  /** The components of its `children:` line (decision 0690), by name; absent without one. */
  readonly parts?: () => Parts;
  /** Its declared props with defaults applied, and the other attributes, for a parent that collects it (0690). */
  readonly resolve?: (props: Props) => Resolved;
}

/** What {@link Component.resolve} returns: the declared props and the other attributes. */
export interface Resolved {
  readonly props: Readonly<Record<string, unknown>>;
  readonly attrs: Readonly<Record<string, unknown>>;
}

/** What compiled code passes to {@link component}. */
export interface ComponentDefinition<Props> {
  readonly name: string;
  readonly id: string;
  readonly styles?: StyleNode;
  /** Unused when `live` is given: a live component renders through `live.render` (decision 0180). */
  readonly render: (props: Props, ctx: RenderContext) => Promise<string>;
  /** Makes the component live and registers it under `id`, so the action endpoint can find it. */
  readonly live?: LiveDefinition;
  /** The components of its `children:` line (decision 0690). */
  readonly parts?: () => PartMap;
  /** Applies the defaults of its props and splits off the other attributes (decision 0690). */
  readonly resolve?: (props: Props) => Resolved;
}

const NO_SLOTS: Readonly<Record<string, Content>> = Object.freeze({});

/**
 * Creates a component from compiled code.
 *
 * @example
 * ```ts
 * export default component<{ name: string }>({
 *   name: "Hello",
 *   id: "views/Hello",
 *   async render($props, $ctx) { return "<h1>Hello</h1>"; },
 * });
 * ```
 */
export function component<Props>(definition: ComponentDefinition<Props>): Component<Props> {
  const { live } = definition;
  // Only a compound component and its parts use these (decision 0690).
  const extra = {
    ...(definition.parts === undefined ? {} : { parts: definition.parts }),
    ...(definition.resolve === undefined ? {} : { resolve: definition.resolve }),
  };
  if (live !== undefined) {
    const entry = { id: definition.id, name: definition.name, live };
    registerLive(entry);
    return Object.freeze({
      [BRAND]: true as const,
      name: definition.name,
      id: definition.id,
      ...(definition.styles === undefined ? {} : { styles: definition.styles }),
      ...extra,
      live,
      // Children and slots are ignored: an action re-renders without the caller, so they could not be repeated.
      render: (props: Props, options: RenderOptions = {}) =>
        traceComponent(entry, true, () => renderLive(entry, props, options.context)),
    });
  }
  return Object.freeze({
    [BRAND]: true as const,
    name: definition.name,
    id: definition.id,
    ...(definition.styles === undefined ? {} : { styles: definition.styles }),
    ...extra,
    // Recorded in the render tree of the DevTools panel under `whippet dev` only (decision 0441).
    render: (props: Props, options: RenderOptions = {}) =>
      traceComponent(definition, false, () => definition.render(props, renderContext(options))),
  });
}

/**
 * The context a component renders with. Every render of every component builds one, so the usual cases (a component
 * called from another, which passes its depth, or rendered on its own) are plain object literals: spreading the
 * optional parts made a small page's render about 60% slower (decision 0683). Only a page has a route.
 */
function renderContext(options: RenderOptions): RenderContext {
  const children = options.children ?? null;
  const slots = options.slots ?? NO_SLOTS;
  if (options.route === undefined) {
    return options.depth === undefined
      ? { children, slots, context: options.context }
      : { children, slots, context: options.context, depth: options.depth };
  }
  return {
    children,
    slots,
    context: options.context,
    route: options.route,
    ...(options.depth === undefined ? {} : { depth: options.depth }),
  };
}

/**
 * Whether a value is a compiled component.
 *
 * @example
 * ```ts
 * isComponent(Login); // true
 * ```
 */
export function isComponent(value: unknown): value is Component<unknown> {
  return typeof value === "object" && value !== null && BRAND in value;
}

/**
 * Renders a component called from a template, as in `Card(title="Hi")`. Throws a `TypeError` naming the call
 * when the value is not a component, for example a misspelled import.
 *
 * @example
 * ```ts
 * $o += await renderComponent(Card, { title: "Hi" }, { children: null, slots: {}, context: $ctx.context }, "Card");
 * ```
 */
export function renderComponent(
  value: unknown,
  props: object,
  options: RenderOptions,
  name: string,
  collect?: Collector,
): Promise<string> {
  if (!isComponent(value)) return Promise.reject(notAComponent(value, name));
  // A call in content that a compound component is reading (decision 0690).
  if (collect !== undefined) return collectedOrRendered(collect, value, props, options);
  // A component rendered by value (a Markdown entry's `entry.load()`) brings its client modules (decision 0486).
  noteRendered(value);
  return value.render(props, options);
}

async function collectedOrRendered(
  collect: Collector,
  value: Component<unknown>,
  props: object,
  options: RenderOptions,
): Promise<string> {
  const handled = await collected(collect, value, props, options);
  if (handled !== null) return handled;
  noteRendered(value);
  return value.render(props, options);
}

/**
 * The error for a value used as a component that is not one. Without the `.whip` loader, Bun imports a
 * `.whip` file as its path string, which would otherwise fail later as "render is not a function".
 *
 * @example
 * ```ts
 * if (!isComponent(Page)) throw notAComponent(Page, "render()");
 * ```
 */
export function notAComponent(value: unknown, name: string): TypeError {
  if (typeof value === "string" && value.endsWith(".whip")) {
    return new TypeError(
      `${name} received the path ${JSON.stringify(value)} instead of a component: the .whip loader is not ` +
        `registered. Add preload = ["whippet-lang/register"] to bunfig.toml, and also under [test] for bun test.`,
    );
  }
  return new TypeError(`${name} is not a Whippet component. Import it from a .whip file.`);
}

/**
 * Output for `@children`: the caller's default content, or nothing. `depth` is the number of browser roots around
 * the place it goes (decision 0672).
 *
 * @example
 * ```ts
 * $o += await children($ctx, $$p);
 * ```
 */
export async function children(ctx: RenderContext, depth?: number): Promise<string> {
  return ctx.children === null ? "" : ctx.children(depth);
}

/**
 * Output for `@render name`: the caller's named slot, or nothing. Only own keys count, so a slot named
 * `constructor` is never found on the prototype.
 *
 * @example
 * ```ts
 * $o += await slot($ctx, "actions", $$p);
 * ```
 */
export async function slot(ctx: RenderContext, name: string, depth?: number): Promise<string> {
  const content = Object.hasOwn(ctx.slots, name) ? ctx.slots[name] : undefined;
  return content === undefined ? "" : content(depth);
}
