/**
 * Shadow TypeScript: a `.whip` file turned into a TypeScript module that type-checks every embedded
 * expression in its real scope, plus a table that maps shadow offsets back to the `.whip` source
 * (decision 0050). `whippet check` and the ESLint parser both build on it.
 *
 * Pure: no file access. The module imports `whippet-lang` for `Component` and `ResolvedContext`, and `elysia` for
 * `t` when the file has `@server` or `@route`; the caller resolves those imports and `.whip` imports.
 */
import type { File } from "./ast";
import { bindableProps, REST_KEY, renderedSlots, rendersRest } from "./props";
import { slotsType } from "./shadow/declaration";
import { createEmitter, emit, emitSource, type MappingRole, type ShadowMapping } from "./shadow/emitter";
import { mapShadowOffset, mapShadowRange, type MappedRange } from "./shadow/map";
import { emitNodes, localComponents, usesMotion } from "./shadow/markup";
import {
  emitClient,
  emitImports,
  emitLocalHead,
  emitPropsDestructure,
  emitEvents,
  emitPropsType,
  emitRoute,
  emitRouteData,
  emitServer,
} from "./shadow/sections";

export type { MappedRange, MappingRole, ShadowMapping };
export { mapShadowOffset, mapShadowRange };
export { declaration } from "./shadow/declaration";

/**
 * Options for {@link shadow}.
 *
 * @example
 * ```ts
 * const options: ShadowOptions = { filename: "views/Login.whip" };
 * const { code } = shadow(parse(source, options.filename).file, source, options);
 * ```
 */
export interface ShadowOptions {
  /** Path shown in the header comment, for example `views/Login.whip`. */
  readonly filename: string;
}

/**
 * Result of {@link shadow}.
 *
 * @example
 * ```ts
 * const result: ShadowResult = shadow(file, source, { filename: "Card.whip" });
 * result.mappings.length; // ranges that map type errors back to the .whip file
 * ```
 */
export interface ShadowResult {
  /** A TypeScript module. Its default export has the component's exact type. */
  readonly code: string;
  /** Mapped ranges in shadow order. Offsets outside every mapping are generated scaffold. */
  readonly mappings: readonly ShadowMapping[];
}

// Declared helpers. Their names start with `$$`, which user code never uses, so they cannot clash with
// imports or template names. `$event` has the DOM's type for the event's name (the window's events with `.window`);
// any other name is a custom event, such as one sent with `dispatch()`, whose detail is unknown (decision 0262).
const PRELUDE = `import type { Component as $$Component, Content as $$Content, Deferred as $$Deferred, PartOf as $$PartOf, ResolvedContext as $$ResolvedContext } from "whippet-lang";
declare function $$content(value: $$Content | null | undefined): void;
type $$IsPart<C, P> = C extends { readonly parts?: () => infer M } ? (unknown extends M ? unknown : "@rest" extends keyof M ? unknown : P extends M[keyof M] ? unknown : never) : unknown;
declare function $$part<C, P>(parent: C, part: P & $$IsPart<C, P>): void;
declare function $$props<P>(component: $$Component<P>, props: NoInfer<P>): void;
declare function $$local<P, S extends string = never>(render: (props: P) => Promise<void>, slots: readonly S[]): $$Component<P> & { readonly $$slots?: (name: S) => void };
type $$SlotOf<C> = C extends { readonly $$slots?: (name: infer S) => void } ? S : string;
type $$Collects<P, C> = P extends { readonly parts?: () => infer M } ? (unknown extends M ? false : C extends M[keyof M] ? true : false) : false;
declare function $$slot<C, P = unknown>(component: C, name: $$Collects<P, C> extends true ? string : $$SlotOf<C>, parent?: P): void;
declare function $$never(value: never): void;
declare function $$awaited<T>(value: T): T extends $$Deferred<infer U> ? U : Awaited<T>;
declare function $$caught(): unknown;
declare function $$str(value: unknown): string;
declare function $$state<T>(value: T): T;
type $$EventOf<K extends string, M> = K extends keyof M ? M[K] : CustomEvent<any>;
type $$ElementOf<T extends string> = T extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[T] : T extends keyof SVGElementTagNameMap ? SVGElementTagNameMap[T] : HTMLElement;
declare function $$on<K extends string, T extends string = "">(event: K, handler: ($event: $$EventOf<K, HTMLElementEventMap> & { readonly currentTarget: $$ElementOf<T> }) => unknown, tag?: T): void;
declare function $$onWindow<K extends string>(event: K, handler: ($event: $$EventOf<K, WindowEventMap>) => unknown): void;
declare function $$bindValue(target: string | number | null | undefined): void;
declare function $$bindChecked(target: boolean | null | undefined): void;
type $$Detail<P, K extends string> = \`on:\${K}\` extends keyof P ? (NonNullable<P[\`on:\${K}\`]> extends ($event: infer E) => unknown ? E : $$EventOf<K, HTMLElementEventMap>) : $$EventOf<K, HTMLElementEventMap>;
declare function $$onCall<P, K extends string>(component: $$Component<P>, event: K, handler: ($event: $$Detail<P, K>) => unknown): never;
declare function $$bindCall<P, K extends string>(component: $$Component<P>, event: K, set: ($value: $$Detail<P, K> extends CustomEvent<infer D> ? D : any) => void): never;
declare function $$assign<T>(target: T, value: NoInfer<T>): void;
declare function $$tag(name: keyof HTMLElementTagNameMap): void;
`;

// `fetch` lines (decision 0500): the URL is text or a URL, the options are `FetchOptions` of the data's type.
const FETCH_PRELUDE = `import type { FetchOptions as $$FetchOptions, FetchResult as $$FetchResult } from "whippet-lang/client";
declare function $$fetch<T = unknown>(url: () => string | URL, options?: () => $$FetchOptions<NoInfer<T>>): $$FetchResult<T>;
`;

const ELYSIA_PRELUDE = `import type { Static as $$Static, t as $$t } from "elysia";
`;

// `ctx` is the resolved context with the request's session, as in `@route` (decision 0103). `fail()` returns the
// value an action returns to fail; `errors` has the keys of the `fail()` calls; `pending()` takes only this
// component's actions; a live component cannot render another one (decision 0171).
const SERVER_PRELUDE = `declare const $$failed: unique symbol;
interface $$Failure { readonly [$$failed]: true }
interface $$Server {
  readonly ctx: $$ResolvedContext;
  readonly t: typeof $$t;
  fail(errors: Readonly<Record<string, string>>): $$Failure;
  dispatch<K extends string>(event: K, ...detail: K extends keyof $$Events ? [detail: $$Events[K]] : [detail?: unknown]): void;
  redirect(url: string): never;
}
declare function $$server(): $$Server;
type $$ListenTarget = string | { readonly name: string; readonly publish: boolean; readonly primaryKey: string } | { readonly model: { readonly name: string; readonly publish: boolean; readonly primaryKey: string } };
declare function $$listen(topics: $$ListenTarget | readonly $$ListenTarget[]): void;
declare function $$errors<K extends string>(): Readonly<Partial<Record<K, string>>>;
declare function $$pending<A>(): (action?: A, ...args: readonly unknown[]) => boolean;
declare function $$notLive<C>(component: C & (C extends { readonly live: object } ? never : unknown)): void;
`;

// `store name` (decision 0009): the import must be what `store(...)` returns (WHIP5005).
const STORE_PRELUDE = `import type { Store as $$Store } from "whippet-lang/client";
declare function $$store(value: $$Store<object>): void;
`;

// Transitions (decision 0350): each built-in's options have their own type, and `use` takes a `defineTransition`
// result (WHIP5006).
const TRANSITION_PRELUDE = `import type { FlipOptions as $$FlipOptions, Transition as $$Transition, TransitionOptions as $$TransitionOptions } from "whippet-lang/client";
declare function $$transition<K extends keyof $$TransitionOptions>(name: K, options: $$TransitionOptions[K]): void;
declare function $$transitionUse(value: $$Transition): void;
declare function $$flip(options: $$FlipOptions): void;
`;

// `@route` (decision 0110): loads see the resolved context with its session, `t`, and the throwing built-ins.
const ROUTE_PRELUDE = `interface $$Route {
  readonly ctx: $$ResolvedContext;
  readonly t: typeof $$t;
  redirect(url: string): never;
  notFound(): never;
  defer<T>(value: T | PromiseLike<T>): $$Deferred<T>;
}
declare function $$route(): $$Route;
declare function $$input<T>(): T;
`;

/**
 * Builds the shadow TypeScript of a parsed file.
 *
 * @example
 * ```ts
 * const { file } = parse(source, "views/Dashboard.whip");
 * const { code, mappings } = shadow(file, source, { filename: "views/Dashboard.whip" });
 * // Type-check `code` as `Dashboard.whip.ts`, then map each diagnostic back:
 * const range = mapShadowRange(mappings, diagnostic.start, diagnostic.start + diagnostic.length);
 * ```
 */
export function shadow(file: File, source: string, options: ShadowOptions): ShadowResult {
  const e = createEmitter(source);
  e.live = file.server !== null;
  const props = file.props?.props ?? [];
  emit(e, `// Shadow TypeScript for ${options.filename}, generated by whippet check. Do not edit.\n`);
  emitImports(e, file);
  emit(e, PRELUDE);
  if (file.server !== null || file.route !== null) emit(e, ELYSIA_PRELUDE);
  if (file.server !== null) emit(e, SERVER_PRELUDE);
  if ((file.client?.stores.length ?? 0) > 0) emit(e, STORE_PRELUDE);
  if ((file.client?.fetches.length ?? 0) > 0) emit(e, FETCH_PRELUDE);
  if (file.route !== null) emit(e, ROUTE_PRELUDE);
  if (usesMotion(file.body)) emit(e, TRANSITION_PRELUDE);
  emit(e, "type $$Props = ");
  emitPropsType(e, props, file.props?.events ?? []);
  emitEvents(e, file);
  // The components of a `children:` line (decision 0690), so a caller's content is checked against them.
  const parts = file.props?.parts;
  if (parts !== undefined) {
    emit(e, ";\ntype $$Parts = {\n");
    for (const part of parts.components) {
      emit(e, `readonly ${part.name}: typeof `);
      emitSource(e, part.span.start.offset, part.span.end.offset);
      emit(e, ";\n");
    }
    // Plain `@children` renders the content that is not a part, so other calls may stand there too.
    if (rendersRest(file.body)) emit(e, `readonly "${REST_KEY}": true;\n`);
    emit(e, "}");
  }
  // A live component is marked, so a live component that renders it fails `$$notLive` (WHIP5004).
  const component = parts === undefined ? "$$Component<$$Props>" : "$$Component<$$Props, $$Parts>";
  // The slot names it renders, so a caller's `@slot` is checked against them (WHIP3003, decision 0851).
  const slotted = `${component} & ${slotsType(file.body)}`;
  const type = e.live ? `${slotted} & { readonly live: object }` : slotted;
  emit(e, `;\ndeclare const $$default: ${type};\nexport default $$default;\n`);

  for (const node of localComponents(file.body)) {
    emitLocalHead(e, node);
    emitNodes(e, node.children);
    emit(
      e,
      `}, [${renderedSlots(node.children)
        .map((name) => JSON.stringify(name))
        .join(", ")}]);\n`,
    );
  }

  emitRoute(e, file);
  emit(e, "export async function $$render($$input: $$Props): Promise<void> {\n");
  emitPropsDestructure(e, props, bindableProps(file).size > 0);
  if (parts !== undefined) emit(e, "const children: readonly $$PartOf<$$Parts>[] = [];\n");
  emitRouteData(e, file);
  emitServer(e, file);
  emitClient(e, file);
  emitNodes(e, file.body);
  emit(e, "}\n");
  return { code: e.chunks.join(""), mappings: e.mappings };
}
