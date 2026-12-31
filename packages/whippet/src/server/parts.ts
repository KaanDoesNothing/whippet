/**
 * Compound components (decision 0690): a component with a `children: A | B` line receives the calls of `A` and `B`
 * in its content as data, and renders them itself.
 *
 * The compiler cannot know at a call site whether the callee collects, so every content closure takes an optional
 * {@link Collector} and passes it to the calls written directly in it. `renderComponent` hands such a call to
 * {@link collected}: a part is recorded (or skipped) and renders nothing; another call is skipped while collecting
 * and rendered while only the rest of the content is wanted.
 */
import type { Component, Content, RenderContext, RenderOptions } from "./component";

/**
 * One call found in a compound component's content.
 *
 * @example
 * ```ts
 * // In ToggleGroup.whip, `children: ToggleGroupItem` makes `children` a list of these:
 * const part: Part<"ToggleGroupItem", { readonly value: string }> = children[0];
 * part.props.value; // "bold"
 * ```
 */
export interface Part<Name extends string = string, Props = Readonly<Record<string, unknown>>, Child = unknown> {
  /** The part's name as the parent lists it, which tells parts apart. */
  readonly name: Name;
  /** Its declared props, with their defaults applied. */
  readonly props: Props;
  /** Every other attribute of the call: forwarded `on:` handlers and `bind:` included (decision 0671). */
  readonly attrs: Readonly<Record<string, unknown>>;
  /** Its default content, rendered with `@children part.content`. */
  readonly content: Content | null;
  /** Its named slots. */
  readonly slots: Readonly<Record<string, Content>>;
  /** Its own parts, when its component has a `children:` line too; otherwise empty. */
  readonly children: readonly Child[];
}

/**
 * A component's declared props as a part sees them: required, with defaults applied, without the rest prop's index
 * signature and the `on:` events.
 *
 * @example
 * ```ts
 * type P = PartProps<{ readonly value?: string; readonly [attribute: string]: unknown }>; // { readonly value: string }
 * ```
 */
export type PartProps<P> = {
  readonly [K in keyof P as string extends K ? never : K extends `on:${string}` ? never : K]-?: P[K];
};

/**
 * The parts a `children: A | B` line gives, from the map of its components.
 *
 * @example
 * ```ts
 * type Item = PartOf<{ ToggleGroupItem: typeof ToggleGroupItem }>; // Part<"ToggleGroupItem", ...>
 * ```
 */
export type PartOf<M> = {
  [K in keyof M & string]: M[K] extends Component<infer P, infer Q> ? Part<K, PartProps<P>, PartOf<Q>> : never;
}[keyof M & string];

/** The components of a `children:` line, by the names it lists. */
export type PartMap = object;

/**
 * What a content closure passes to the calls in it while a compound component reads its content: the parts by
 * component, and the list to record them in, or `null` to skip them and render the rest.
 *
 * @example
 * ```ts
 * await content(depth, new Collector(new Map([[ToggleGroupItem, "ToggleGroupItem"]]), found));
 * ```
 */
export class Collector {
  constructor(
    readonly names: ReadonlyMap<unknown, string>,
    readonly found: Part[] | null,
  ) {}
}

function namesOf(map: PartMap): Map<unknown, string> {
  return new Map(Object.entries(map).map(([name, value]) => [value, name]));
}

async function collect(content: Content, map: PartMap, depth: number | undefined): Promise<Part[]> {
  const found: Part[] = [];
  await content(depth, new Collector(namesOf(map), found));
  return found;
}

/** Content of a part that has parts itself: rendering it renders what is not one of them. */
function withoutParts(content: Content, map: PartMap): Content {
  return (depth) => content(depth, new Collector(namesOf(map), null));
}

/**
 * Handles a call made while a compound component reads its content. Returns `null` when the call renders as
 * usual (skip mode, not a part), or the output instead of it: always empty.
 *
 * @example
 * ```ts
 * const handled = await collected(collector, ToggleGroupItem, props, options);
 * if (handled !== null) return handled;
 * ```
 */
export async function collected(
  collector: Collector,
  value: Component<unknown>,
  props: object,
  options: RenderOptions,
): Promise<string | null> {
  const name = collector.names.get(value);
  if (collector.found === null) return name === undefined ? null : "";
  if (name === undefined) return "";
  // Recorded before anything is awaited, so the list keeps the order of the calls.
  const index = collector.found.push(PENDING) - 1;
  const map = value.parts?.();
  const own = typeof map === "object" && map !== null ? map : undefined;
  const content = options.children ?? null;
  const resolved =
    value.resolve === undefined
      ? { props: Object.fromEntries(Object.entries(props)), attrs: {} }
      : value.resolve(props);
  collector.found[index] = {
    name,
    props: resolved.props,
    attrs: resolved.attrs,
    content: own === undefined || content === null ? content : withoutParts(content, own),
    slots: options.slots ?? {},
    children: own === undefined || content === null ? [] : await collect(content, own, options.depth),
  };
  return "";
}

const PENDING: Part = Object.freeze({ name: "", props: {}, attrs: {}, content: null, slots: {}, children: [] });

/**
 * The parts of a compound component's content, for its `children:` line.
 *
 * @example
 * ```ts
 * const children = await parts($ctx, { ToggleGroupItem }, $$p);
 * ```
 */
export async function parts(ctx: RenderContext, map: PartMap, depth?: number): Promise<Part[]> {
  return ctx.children === null ? [] : collect(ctx.children, map, depth);
}

/**
 * Output for plain `@children` in a compound component: the content that is not one of its parts.
 *
 * @example
 * ```ts
 * $o += await rest($ctx, { ContextMenuItem }, $$p);
 * ```
 */
export async function rest(ctx: RenderContext, map: PartMap, depth?: number): Promise<string> {
  return ctx.children === null ? "" : withoutParts(ctx.children, map)(depth);
}

/**
 * Output for `@children expr`: content held in a value, such as a part's.
 *
 * @example
 * ```ts
 * $o += await content(part.content, $$p);
 * ```
 */
export async function content(value: Content | null | undefined, depth?: number): Promise<string> {
  return value === null || value === undefined ? "" : value(depth);
}
