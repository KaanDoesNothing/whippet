/**
 * What `whippet dev` records about each page request for the DevTools panel (decision 0441): the matched route
 * and file, params, query, what each `@route` section loaded and how long it took, the render time and the tree
 * of components that rendered.
 *
 * Off unless the dev server's app process calls {@link enableTracing}; until then every hook here is one boolean
 * check, so production pays nothing measurable. Nothing in this module serves or links the panel: that lives in
 * `src/devtools/server.ts`, which only the dev command imports, so no production build contains it.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { relative, sep } from "node:path";
import { activeSpan } from "../telemetry/tracer";

/**
 * One component in the render tree of a request.
 *
 * @example
 * ```ts
 * const node: TraceComponent = { name: "Card", id: "app/components/Card", live: false, ms: 0.4, children: [] };
 * ```
 */
export interface TraceComponent {
  readonly name: string;
  /** The component id: its project-relative path without extension, `#Name` for a local component. */
  readonly id: string;
  /** Whether it is a live component (`@server`). */
  readonly live: boolean;
  /** Milliseconds its render took, children included. */
  ms: number;
  readonly children: TraceComponent[];
}

/**
 * What one `@route` section loaded.
 *
 * @example
 * ```ts
 * const load: TraceLoad = { file: "app/pages/index.whip", ms: 3.1, data: { user: { name: "Ada" } } };
 * ```
 */
export interface TraceLoad {
  /** Project-relative path of the page or layout. */
  readonly file: string;
  readonly ms: number;
  /** A JSON-safe preview of the loaded values (see {@link preview}). */
  readonly data: unknown;
}

/**
 * Everything recorded about one page request.
 *
 * @example
 * ```ts
 * const trace = findTrace("k3x9");
 * trace?.route; // "/users/:id"
 * ```
 */
export interface Trace {
  readonly id: string;
  readonly method: string;
  /** The URL path and query as requested. */
  readonly url: string;
  /** The matched route pattern, for example `/users/:id`. */
  readonly route: string;
  /** Project-relative path of the page file. */
  readonly file: string;
  /** Project-relative paths of its layouts, outermost first. */
  readonly layouts: readonly string[];
  readonly params: unknown;
  readonly query: unknown;
  readonly loads: TraceLoad[];
  /** Milliseconds spent rendering components, after every load finished. */
  renderMs: number;
  /** Milliseconds for the whole answer, middleware included. */
  totalMs: number;
  /** The top-level components that rendered: the outermost layout, or the page. */
  readonly components: TraceComponent[];
  /** When the request arrived, in milliseconds since the epoch. */
  readonly at: number;
  /** The OpenTelemetry trace id of the request, whose spans make the waterfall (decision 0729). */
  readonly otelTraceId?: string;
}

/**
 * The routes of the app, as the DevTools panel lists them.
 *
 * @example
 * ```ts
 * const routes: TraceRoutes = { pages: [{ path: "/", file: "app/pages/index.whip" }], api: [], middleware: [] };
 * ```
 */
export interface TraceRoutes {
  readonly pages: readonly { readonly path: string; readonly file: string }[];
  readonly api: readonly { readonly path: string; readonly file: string }[];
  readonly middleware: readonly string[];
}

interface Scope {
  readonly trace: Trace;
  readonly children: TraceComponent[];
}

/** How many traces are kept; older ones are dropped first. */
export const TRACE_LIMIT = 50;

const scope = new AsyncLocalStorage<Scope>();
const traces = new Map<string, Trace>();
let root: string | null = null;
let routes: TraceRoutes = { pages: [], api: [], middleware: [] };

/**
 * Turns tracing on for this process. Only the app process of `whippet dev` calls it.
 *
 * @example
 * ```ts
 * enableTracing("/repo/site");
 * ```
 */
export function enableTracing(projectRoot: string): void {
  root = projectRoot;
}

/**
 * Turns tracing off again and forgets every trace; for tests.
 *
 * @example
 * ```ts
 * afterEach(() => disableTracing());
 * ```
 */
export function disableTracing(): void {
  root = null;
  traces.clear();
  routes = { pages: [], api: [], middleware: [] };
}

/**
 * Whether tracing is on.
 *
 * @example
 * ```ts
 * if (tracing()) recordRoutes({ pages: [], api: [], middleware: [] });
 * ```
 */
export function tracing(): boolean {
  return root !== null;
}

/**
 * A path relative to the project, with forward slashes; paths outside it stay absolute.
 *
 * @example
 * ```ts
 * projectFile("/repo/site/app/pages/index.whip"); // "app/pages/index.whip" when tracing /repo/site
 * ```
 */
export function projectFile(path: string): string {
  if (root === null) return path;
  const rel = relative(root, path);
  return rel.startsWith("..") || rel === path ? path.split(sep).join("/") : rel.split(sep).join("/");
}

/**
 * Records the app's routes, with absolute file paths; the plugin calls it at startup while tracing.
 *
 * @example
 * ```ts
 * recordRoutes({ pages: [{ path: "/", file: "/repo/site/app/pages/index.whip" }], api: [], middleware: [] });
 * ```
 */
export function recordRoutes(table: TraceRoutes): void {
  if (root === null) return;
  routes = {
    pages: table.pages.map((page) => ({ path: page.path, file: projectFile(page.file) })),
    api: table.api.map((route) => ({ path: route.path, file: projectFile(route.file) })),
    middleware: table.middleware.map(projectFile),
  };
}

/**
 * The routes recorded by {@link recordRoutes}.
 *
 * @example
 * ```ts
 * tracedRoutes().pages.length;
 * ```
 */
export function tracedRoutes(): TraceRoutes {
  return routes;
}

/**
 * A trace by id, or `null` once it was dropped or never existed.
 *
 * @example
 * ```ts
 * findTrace("k3x9");
 * ```
 */
export function findTrace(id: string): Trace | null {
  return traces.get(id) ?? null;
}

const MAX_ITEMS = 50;
const MAX_DEPTH = 5;
const MAX_STRING = 2000;

/**
 * A JSON-safe copy of `value` for the panel: strings are cut at 2000 characters, arrays and objects at 50 entries,
 * nesting at five levels, dates become ISO strings, cycles `"[Circular]"` and other objects (class instances,
 * functions, maps) a label such as `"[Map]"`.
 *
 * @example
 * ```ts
 * preview({ at: new Date(0), fn() {} }); // { at: "1970-01-01T00:00:00.000Z", fn: "[Function]" }
 * ```
 */
export function preview(value: unknown, depth = 0, seen = new Set<object>()): unknown {
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value === "undefined") return "[undefined]";
  if (typeof value === "bigint") return `${value.toString()}n`;
  if (typeof value === "function") return "[Function]";
  if (typeof value === "symbol") return value.toString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "[Invalid Date]" : value.toISOString();
  if (seen.has(value)) return "[Circular]";
  if (depth >= MAX_DEPTH) return Array.isArray(value) ? "[Array]" : "[Object]";
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const items: unknown[] = value.slice(0, MAX_ITEMS).map((item: unknown) => preview(item, depth + 1, seen));
      if (value.length > MAX_ITEMS) items.push(`… ${String(value.length - MAX_ITEMS)} more`);
      return items;
    }
    const proto: unknown = Object.getPrototypeOf(value);
    const name = typeof value.constructor === "function" ? value.constructor.name : "Object";
    // Plain objects, also those of another realm (Elysia's params), are shown field by field; anything else by name.
    if (proto !== Object.prototype && proto !== null && name !== "Object") return `[${name}]`;
    const out: Record<string, unknown> = {};
    const keys = Object.keys(value);
    for (const key of keys.slice(0, MAX_ITEMS)) out[key] = preview(Reflect.get(value, key), depth + 1, seen);
    if (keys.length > MAX_ITEMS) out["…"] = `${String(keys.length - MAX_ITEMS)} more`;
    return out;
  } finally {
    seen.delete(value);
  }
}

function newId(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(9))).toString("base64url");
}

function keep(trace: Trace): void {
  traces.set(trace.id, trace);
  for (const id of traces.keys()) {
    if (traces.size <= TRACE_LIMIT) break;
    traces.delete(id);
  }
}

const round = (ms: number): number => Math.round(ms * 100) / 100;

/**
 * The `Server-Timing` header value of a trace: loads, render and the total in milliseconds, and the trace id,
 * which the DevTools panel reads from the page's navigation timing (`PerformanceServerTiming`).
 *
 * @example
 * ```ts
 * serverTiming(trace); // 'load;dur=3.1;desc="@route loads", render;dur=1.2, total;dur=4.8, trace;desc="k3x9"'
 * ```
 */
export function serverTiming(trace: Trace): string {
  const load = trace.loads.reduce((sum, item) => sum + item.ms, 0);
  return [
    `load;dur=${String(round(load))};desc="@route loads"`,
    `render;dur=${String(round(trace.renderMs))}`,
    `total;dur=${String(round(trace.totalMs))}`,
    `trace;desc="${trace.id}"`,
  ].join(", ");
}

/**
 * Runs the answer to a page request inside a new trace while tracing is on, and adds the `Server-Timing` header
 * to its response. Without tracing it only calls `answer`.
 *
 * @example
 * ```ts
 * return traceRequest({ request, route: entry.path, file: entry.file, layouts: entry.layouts, params, query }, () =>
 *   render(),
 * );
 * ```
 */
export async function traceRequest(
  info: {
    readonly request: Request;
    readonly route: string;
    readonly file: string;
    readonly layouts: readonly string[];
    readonly params: unknown;
    readonly query: unknown;
  },
  answer: () => Promise<Response>,
): Promise<Response> {
  if (root === null) return answer();
  const url = new URL(info.request.url);
  const otelTraceId = activeSpan()?.context.traceId;
  const trace: Trace = {
    id: newId(),
    method: info.request.method,
    url: url.pathname + url.search,
    route: info.route,
    file: projectFile(info.file),
    layouts: info.layouts.map(projectFile),
    params: preview(info.params),
    query: preview(info.query),
    loads: [],
    renderMs: 0,
    totalMs: 0,
    components: [],
    at: Date.now(),
    ...(otelTraceId === undefined ? {} : { otelTraceId }),
  };
  const started = performance.now();
  const response = await scope.run({ trace, children: trace.components }, answer);
  trace.totalMs = round(performance.now() - started);
  nestLayouts(trace);
  keep(trace);
  try {
    response.headers.append("server-timing", serverTiming(trace));
  } catch {
    // A response with immutable headers (one fetched from elsewhere) keeps them; the trace is still kept.
  }
  return response;
}

/**
 * Puts the page inside its layouts in the render tree. They render inside out (the page first, then each layout
 * around the HTML before it), so they arrive as siblings; the panel shows them as they appear on the page.
 *
 * @example
 * ```ts
 * nestLayouts(trace); // [page, inner, outer] becomes [outer > inner > page]
 * ```
 */
export function nestLayouts(trace: Trace): void {
  const nodes = trace.components;
  if (trace.layouts.length === 0 || nodes.length !== trace.layouts.length + 1) return;
  const outermostFirst = [...nodes].reverse();
  for (let i = outermostFirst.length - 1; i > 0; i--) {
    const inner = outermostFirst[i];
    if (inner !== undefined) outermostFirst[i - 1]?.children.push(inner);
  }
  nodes.splice(0, nodes.length, ...outermostFirst.slice(0, 1));
}

/**
 * Times one `@route` section and records a preview of what it loaded.
 *
 * @example
 * ```ts
 * const data = await traceLoad(file, () => runRoute(route, params, request));
 * ```
 */
export async function traceLoad<T>(file: string, load: () => Promise<T>): Promise<T> {
  const current = root === null ? undefined : scope.getStore();
  if (current === undefined) return load();
  const started = performance.now();
  const data = await load();
  current.trace.loads.push({ file: projectFile(file), ms: round(performance.now() - started), data: preview(data) });
  return data;
}

/**
 * Times the render of a page with its layouts.
 *
 * @example
 * ```ts
 * const html = await traceRender(() => render());
 * ```
 */
export async function traceRender<T>(render: () => Promise<T>): Promise<T> {
  const current = root === null ? undefined : scope.getStore();
  if (current === undefined) return render();
  const started = performance.now();
  try {
    return await render();
  } finally {
    current.trace.renderMs = round(current.trace.renderMs + performance.now() - started);
  }
}

/**
 * Records a component in the render tree of the current trace and runs its render, so the components it renders
 * become its children.
 *
 * @example
 * ```ts
 * render: (props, options) => traceComponent(definition, false, () => definition.render(props, ctx)),
 * ```
 */
export function traceComponent<T>(
  component: { readonly name: string; readonly id: string },
  live: boolean,
  render: () => Promise<T>,
): Promise<T> {
  const current = root === null ? undefined : scope.getStore();
  if (current === undefined) return render();
  const node: TraceComponent = { name: component.name, id: component.id, live, ms: 0, children: [] };
  current.children.push(node);
  const started = performance.now();
  return scope.run({ trace: current.trace, children: node.children }, async () => {
    try {
      return await render();
    } finally {
      node.ms = round(performance.now() - started);
    }
  });
}
