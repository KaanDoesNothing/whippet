/**
 * What the data layer remembers about one request (decisions 0751 and 0754): which replicated data objects wrote
 * during it, so its later reads go to the primary, and, in development or under `expectNoNPlusOne`, the shapes of its
 * queries for the N+1 check.
 *
 * The plugin enters a fresh scope at the start of every routed request, but only while something needs one: query
 * checks are on, or a data object has replicas. Otherwise the hook is one boolean check and nothing is stored.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Where the N+1 check of a scope sends what it finds, and how many runs make a pattern.
 *
 * @example
 * ```ts
 * const sink: QuerySink = { threshold: 5, report: (problem) => problems.push(problem) };
 * ```
 */
export interface QuerySink {
  /** Runs of one statement shape with different values in one scope that count as N+1. */
  readonly threshold: number;
  readonly report: (problem: QueryProblem) => void;
}

/**
 * One N+1 pattern found in a request.
 *
 * @example
 * ```ts
 * const problem: QueryProblem = {
 *   statement: 'SELECT * FROM "posts" WHERE "userId" = ?',
 *   summary: "SELECT posts",
 *   model: "posts",
 *   columns: ["userId"],
 *   relation: "users.posts",
 *   count: 6,
 *   suggestion: 'db.users.with("posts")',
 *   location: "app/pages/users.whip:14:22",
 *   request: "GET /users",
 *   at: Date.now(),
 * };
 * ```
 */
export interface QueryProblem {
  /** The statement with every value as `?` and lists of values as `(?…)`. */
  readonly statement: string;
  /** Its first keyword and table, as the telemetry span is named: `SELECT posts`. */
  readonly summary: string;
  /** The model queried, when the query builder ran it. */
  readonly model: string | null;
  /** The columns its conditions compare. */
  readonly columns: readonly string[];
  /** The relation that would load these rows at once, `users.posts`, when one fits. */
  readonly relation: string | null;
  /** How many times it ran with different values; grows while the request goes on. */
  count: number;
  /** What to write instead: `db.users.with("posts")`, or advice when no relation fits. */
  readonly suggestion: string;
  /** The first frame of the app's code that ran it, relative to the project: `app/pages/users.whip:14:22`. */
  readonly location: string | null;
  /** The request it happened in, `GET /users`, or `null` outside a request. */
  readonly request: string | null;
  readonly at: number;
}

/** The query shapes seen in one scope. */
export interface ShapeCount {
  readonly values: Set<string>;
  problem: QueryProblem | null;
}

/**
 * One request's data scope.
 *
 * @example
 * ```ts
 * currentDataScope()?.wrote.has(router); // this request wrote through `router`
 * ```
 */
export interface DataScope {
  /** Replicated drivers that ran a write in this scope: their reads go to the primary from then on. */
  readonly wrote: Set<object>;
  /** The N+1 check, or `null` when it is off. */
  readonly checks: { readonly sink: QuerySink; readonly shapes: Map<string, ShapeCount> } | null;
  /** `GET /users`, for reports. */
  readonly request: string | null;
}

// `undefined` is stored to clear a scope again (see keepDataScope).
const scope = new AsyncLocalStorage<DataScope | undefined>();
let devSink: QuerySink | null = null;
let collectors = 0;
let replicated = 0;

/**
 * Turns the N+1 check on for every request of this process, reporting to `sink`; `null` turns it off. The plugin
 * calls it outside production.
 *
 * @example
 * ```ts
 * watchQueries({ threshold: 5, report: (problem) => log.warn(problem.suggestion) });
 * ```
 */
export function watchQueries(sink: QuerySink | null): void {
  devSink = sink;
}

/**
 * Notes that a data object with replicas exists, so requests get a scope for read-your-writes.
 *
 * @example
 * ```ts
 * noteReplicated();
 * ```
 */
export function noteReplicated(): void {
  replicated += 1;
}

/**
 * Whether queries should be noted at all: the one check the query path makes when nothing needs it.
 *
 * @example
 * ```ts
 * if (checking()) noteQuery(text, params, hint);
 * ```
 */
export function checking(): boolean {
  return devSink !== null || collectors > 0;
}

/**
 * The scope of the running request, or `undefined` outside one.
 *
 * @example
 * ```ts
 * const scope = currentDataScope();
 * ```
 */
export function currentDataScope(): DataScope | undefined {
  return scope.getStore();
}

function fresh(request: string | null, sink: QuerySink | null): DataScope {
  return { wrote: new Set(), checks: sink === null ? null : { sink, shapes: new Map() }, request };
}

/**
 * Starts a fresh scope for a request when something needs one. A scope already current (a test's
 * `expectNoNPlusOne` around `app.handle`) passes its check on, so the request reports to the test.
 *
 * @example
 * ```ts
 * plugin.onRequest(({ request }) => enterDataScope(request));
 * ```
 */
export function enterDataScope(request: Request): void {
  if (devSink === null && collectors === 0 && replicated === 0) return;
  const outer = scope.getStore();
  const label = `${request.method} ${new URL(request.url).pathname}`;
  scope.enterWith(fresh(label, outer?.checks?.sink ?? devSink));
}

/**
 * Runs `fn` so that a scope entered by a request it dispatches in process (a page's same-origin `fetch` line) does
 * not replace the caller's: Bun's `run` does not undo an `enterWith`, so the scope is put back by hand.
 *
 * @example
 * ```ts
 * const response = await keepDataScope(() => app.handle(request));
 * ```
 */
export function keepDataScope<T>(fn: () => Promise<T>): Promise<T> {
  // A scope entered before `fn`'s first `await` would stay current for the caller; one entered later only reaches
  // `fn`'s own continuation. Putting the caller's back once `fn` returned its promise covers both.
  const saved = scope.getStore();
  try {
    return fn();
  } finally {
    scope.enterWith(saved);
  }
}

/**
 * Runs `fn` in a new scope whose N+1 check reports to `sink`; `expectNoNPlusOne` uses it.
 *
 * @example
 * ```ts
 * await runCollecting({ threshold: 5, report: (p) => found.push(p) }, () => render());
 * ```
 */
export async function runCollecting<T>(sink: QuerySink, fn: () => Promise<T> | T): Promise<T> {
  collectors += 1;
  try {
    // A request handled inside `fn` enters its own scope, which `run` does not undo in Bun.
    return await keepDataScope(() => scope.run(fresh(null, sink), async () => await fn()));
  } finally {
    collectors -= 1;
  }
}
