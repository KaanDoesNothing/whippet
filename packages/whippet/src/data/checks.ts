/**
 * The N+1 check (decision 0751): within one request, the same statement shape run again and again with different
 * values (a query inside a loop over rows) is reported once, with the relation that would load the rows at once.
 *
 * Only in development and inside `expectNoNPlusOne`: every caller first asks {@link checking}, one boolean, so
 * production does not build shapes, keys or stacks.
 */
import { relative, resolve, sep } from "node:path";
import { projectFile, tracing } from "../devtools/trace";
import { querySummary } from "../telemetry/instrument";
import type { AnyModel } from "./model";
import { currentDataScope, type QueryProblem } from "./scope";

/**
 * What the query builder knows about a statement: its model, the data object's models and the columns compared.
 *
 * @example
 * ```ts
 * const hint: QueryHint = { model: posts, models: { users, posts }, columns: ["userId"] };
 * ```
 */
export interface QueryHint {
  readonly model: AnyModel;
  readonly models: Readonly<Record<string, AnyModel>>;
  readonly columns: readonly string[];
}

/** Runs of one shape with different values before it is reported, unless a sink says otherwise. */
export const DEFAULT_THRESHOLD = 5;

/** Distinct value lists remembered per shape: enough to count past any threshold without growing forever. */
const MAX_VALUES = 1000;

/**
 * A statement with its values taken out: `$n` and `?` become `?` (casts kept), and a list of placeholders becomes
 * `(?…)`, so `IN` lists of different lengths have one shape.
 *
 * @example
 * ```ts
 * shapeOf('SELECT * FROM "posts" WHERE "id" IN ($1, $2::uuid)'); // 'SELECT * FROM "posts" WHERE "id" IN (?…)'
 * ```
 */
export function shapeOf(text: string): string {
  return text
    .replace(/\$\d+/g, "?")
    .replace(/\(\s*\?(?:::\w+)?(?:\s*,\s*\?(?:::\w+)?)*\s*\)/g, "(?…)")
    .replace(/\s+/g, " ")
    .trim();
}

/** A key for one list of values; values that cannot be written as JSON count by their text. */
function valuesKey(params: readonly unknown[]): string {
  try {
    return JSON.stringify(params, (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value));
  } catch {
    return params.map(String).join("\u0000");
  }
}

/** The key the app uses for a model in `defineData({ models })`, which `db.<key>` reads. */
function keyOf(models: QueryHint["models"], table: string): string {
  return Object.entries(models).find(([, model]) => model.name === table)?.[0] ?? table;
}

/**
 * The relation, and the call, that would load the rows of a repeated query at once.
 *
 * @example
 * ```ts
 * suggestFor({ model: posts, models: { users, posts }, columns: ["userId"] });
 * // { relation: "users.posts", suggestion: 'db.users.with("posts")' }
 * ```
 */
export function suggestFor(hint: QueryHint): { readonly relation: string | null; readonly suggestion: string } {
  const table = hint.model.name;
  const found: { owner: string; name: string }[] = [];
  for (const column of hint.columns) {
    for (const [ownerKey, owner] of Object.entries(hint.models)) {
      for (const [name, relation] of Object.entries(owner.relations)) {
        if (relation.target !== table) continue;
        // A lookup by key is what a belongsTo loads; a lookup by a foreign key is what a hasMany or hasOne loads.
        const fits = relation.kind === "belongsTo" ? column === hint.model.primaryKey : relation.foreignKey === column;
        if (fits) found.push({ owner: ownerKey, name });
      }
    }
  }
  const first = found[0];
  if (first === undefined) {
    const column = hint.columns[0];
    return {
      relation: null,
      suggestion:
        column === undefined
          ? "one query with an IN list of the values"
          : `db.${keyOf(hint.models, table)}.where({ ${column}: [...values] })`,
    };
  }
  const calls = found.map((item) => `db.${item.owner}.with(${JSON.stringify(item.name)})`);
  return {
    relation: `${first.owner}.${first.name}`,
    suggestion: [...new Set(calls)].join(" or "),
  };
}

const SOURCE = resolve(import.meta.dir, "..");

/**
 * The first frame of a stack outside Whippet's own code, relative to the project: where the app ran the query.
 *
 * @example
 * ```ts
 * appFrame(new Error().stack ?? ""); // "app/pages/users.whip:14:22"
 * ```
 */
export function appFrame(stack: string): string | null {
  for (const line of stack.split("\n").slice(1)) {
    // `at name (place)` or `at place`, the place being `file:line:column`.
    const trimmed = line.trim();
    const place = /\(([^()]*)\)$/.exec(trimmed)?.[1] ?? trimmed.replace(/^at\s+(?:async\s+)?/, "");
    const match = /^(.*):(\d+):(\d+)$/.exec(place);
    const file = match?.[1];
    if (match === null || file === undefined || !/[\\/]/.test(file) || /^(?:node|bun|native):/.test(file)) continue;
    if (file.startsWith(SOURCE + sep) || file.startsWith(SOURCE + "/")) continue;
    const shown = tracing() ? projectFile(file) : relative(process.cwd(), file).split(sep).join("/");
    return `${shown}:${match[2] ?? ""}:${match[3] ?? ""}`;
  }
  return null;
}

/**
 * Notes one statement in the current scope's N+1 check, and reports the pattern the moment it repeats often
 * enough. Only reads (`SELECT`, `WITH`) and inserts are checked: a loop of inserts is reported with `insertMany`.
 *
 * @example
 * ```ts
 * if (checking()) noteQuery(text, params, hint);
 * ```
 */
export function noteQuery(text: string, params: readonly unknown[], hint: QueryHint | null): void {
  const scope = currentDataScope();
  const checks = scope?.checks;
  if (checks === undefined || checks === null || params.length === 0) return;
  const { operation, summary } = querySummary(text);
  if (operation !== "SELECT" && operation !== "WITH" && operation !== "INSERT") return;
  const statement = shapeOf(text);
  let shape = checks.shapes.get(statement);
  if (shape === undefined) {
    shape = { values: new Set(), problem: null };
    checks.shapes.set(statement, shape);
  }
  if (shape.values.size < MAX_VALUES) shape.values.add(valuesKey(params));
  if (shape.problem !== null) {
    shape.problem.count += 1;
    return;
  }
  if (shape.values.size < checks.sink.threshold) return;
  const advice =
    operation === "INSERT"
      ? {
          relation: null,
          suggestion:
            hint === null
              ? "one INSERT with several rows"
              : `db.${keyOf(hint.models, hint.model.name)}.insertMany([...])`,
        }
      : hint === null
        ? {
            relation: null,
            suggestion: "one query with an IN list of the values, or with(...) on the query of the rows",
          }
        : suggestFor(hint);
  shape.problem = {
    statement,
    summary,
    model: hint?.model.name ?? null,
    columns: hint?.columns ?? [],
    relation: advice.relation,
    count: shape.values.size,
    suggestion: advice.suggestion,
    location: appFrame(new Error().stack ?? ""),
    request: scope?.request ?? null,
    at: Date.now(),
  };
  checks.sink.report(shape.problem);
}

/**
 * The warning line for a problem, as the dev log and `expectNoNPlusOne` print it.
 *
 * @example
 * ```ts
 * problemText(problem);
 * // 'N+1 queries: SELECT posts ran 5 times with different values in GET /users (posts.userId) at app/pages/users.whip:14:22. Load them at once: db.users.with("posts")'
 * ```
 */
export function problemText(problem: QueryProblem): string {
  const where = problem.request === null ? "" : ` in ${problem.request}`;
  const columns =
    problem.model === null || problem.columns.length === 0
      ? ""
      : ` (${problem.columns.map((column) => `${problem.model ?? ""}.${column}`).join(", ")})`;
  const at = problem.location === null ? "" : ` at ${problem.location}`;
  return (
    `N+1 queries: ${problem.summary} ran ${String(problem.count)} times with different values${where}${columns}${at}. ` +
    `Load them at once: ${problem.suggestion}`
  );
}
