/**
 * The framework's own spans and metrics (decision 0728), one helper per place it instruments: database queries,
 * `cached()` lookups, jobs (queued and run, linked by `traceparent` in the job), emails, live actions, middleware,
 * `@route` loads, render and server routes. Each helper is one check and a direct call while telemetry is off.
 */
import { basename, isAbsolute, relative, sep } from "node:path";
import { formatTraceparent, parseTraceparent, type SpanContext } from "./context";
import { counter, histogram, metricsOn } from "./metrics";
import { SpanKind, now, startSpan, runInSpan, tracingOn, withSpan } from "./tracer";

const off = (): boolean => !tracingOn() && !metricsOn();

/** The answers of {@link sourceFile} for one working directory. */
let sourceFiles: { readonly cwd: string; readonly names: Map<string, string> } = { cwd: "", names: new Map() };

/**
 * A source file as spans name it: relative to the working directory, with forward slashes, so traces do not carry
 * the server's directory layout.
 *
 * @example
 * ```ts
 * sourceFile("/srv/app/app/pages/index.whip"); // "app/pages/index.whip" when run from /srv/app
 * ```
 */
export function sourceFile(file: string): string {
  // Every page request names its files, telemetry on or off, so each answer is kept: the files are the app's own,
  // a bounded set, and the cache starts over when the working directory changes (decision 0810).
  const cwd = process.cwd();
  if (cwd !== sourceFiles.cwd) sourceFiles = { cwd, names: new Map() };
  let name = sourceFiles.names.get(file);
  if (name === undefined) {
    const rel = relative(cwd, file);
    name = (rel.startsWith("..") || isAbsolute(rel) ? basename(file) : rel).split(sep).join("/");
    sourceFiles.names.set(file, name);
  }
  return name;
}

/** Database systems by dialect, as OpenTelemetry's `db.system.name` names them. */
const DB_SYSTEMS = { sqlite: "sqlite", postgres: "postgresql" } as const;

/**
 * The operation and table of a SQL statement, never its values: `SELECT users`. The table is the first one after
 * `FROM`, `INTO`, `UPDATE` or `TABLE`.
 *
 * @example
 * ```ts
 * querySummary('SELECT * FROM "users" WHERE id = ?'); // { operation: "SELECT", collection: "users", summary: "SELECT users" }
 * ```
 */
export function querySummary(text: string): {
  readonly operation: string;
  readonly collection: string | null;
  readonly summary: string;
} {
  const clean = text.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, " ").trim();
  const operation = (/^[a-z]+/i.exec(clean)?.[0] ?? "SQL").toUpperCase();
  const pattern =
    operation === "INSERT"
      ? /\binto\s+([`"[]?[\w.]+)/i
      : operation === "UPDATE"
        ? /^update\s+(?:or\s+\w+\s+)?([`"[]?[\w.]+)/i
        : /\b(?:from|table|into)\s+(?:if\s+(?:not\s+)?exists\s+)?([`"[]?[\w.]+)/i;
  const collection = pattern.exec(outsideCalls(clean))?.[1]?.replace(/^[`"[]/, "") ?? null;
  return { operation, collection, summary: collection === null ? operation : `${operation} ${collection}` };
}

/**
 * The statement with the insides of function calls blanked, so the `FROM` of `EXTRACT(EPOCH FROM now())` or
 * `TRIM(BOTH ' ' FROM name)` is not read as a table; a parenthesised `SELECT` (a subquery) is kept, since its table
 * is the one the statement reads.
 */
function outsideCalls(text: string): string {
  let out = "";
  let blanking = 0;
  const kept: boolean[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (char === "(") {
      const subquery = blanking === 0 && /^\s*select\b/i.test(text.slice(i + 1, i + 16));
      kept.push(subquery);
      if (!subquery) blanking += 1;
      out += blanking > 0 && !subquery ? " " : char;
      continue;
    }
    if (char === ")") {
      const wasKept = kept.pop() ?? true;
      if (!wasKept) blanking -= 1;
      out += blanking > 0 || !wasKept ? " " : char;
      continue;
    }
    out += blanking > 0 ? " " : char;
  }
  return out;
}

const dbDuration = () =>
  histogram("db.client.operation.duration", {
    description: "Duration of database client operations.",
    unit: "s",
    bounds: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10],
  });

/**
 * Runs one database statement in a client span named by its summary, and records its duration. The statement's
 * text and parameters are never recorded (decision 0728).
 *
 * @example
 * ```ts
 * const rows = await traceQuery("sqlite", text, () => run(text, params));
 * await traceQuery("postgres", text, () => client.unsafe(text), { "whippet.db.node": "replica 1" });
 * ```
 */
export async function traceQuery<T>(
  dialect: "sqlite" | "postgres",
  text: string,
  run: () => Promise<T>,
  node?: Readonly<Record<string, string | number>>,
): Promise<T> {
  if (off()) return run();
  const { operation, collection, summary } = querySummary(text);
  const attributes = {
    "db.system.name": DB_SYSTEMS[dialect],
    "db.operation.name": operation,
    ...(collection === null ? {} : { "db.collection.name": collection }),
  };
  const started = now();
  let failed: string | null = null;
  try {
    return await withSpan(
      summary,
      // `node`: which server answered, the primary or a replica (decision 0753).
      { kind: SpanKind.client, attributes: { ...attributes, "db.query.summary": summary, ...node } },
      run,
    );
  } catch (error) {
    failed = error instanceof Error ? error.name : "Error";
    throw error;
  } finally {
    if (metricsOn()) {
      dbDuration().record(
        (now() - started) / 1000,
        failed === null ? attributes : { ...attributes, "error.type": failed },
      );
    }
  }
}

const cacheLookups = () =>
  counter("whippet.cache.lookups", { description: "cached() and page cache lookups by result.", unit: "{lookup}" });

/**
 * Runs a cache read-or-compute in a span named `cache <name>`; `run` reports the result.
 *
 * @example
 * ```ts
 * const value = await traceCache("user", async (result) => { ...; result("hit"); return value; });
 * ```
 */
export function traceCache<T>(name: string, run: (result: (state: string) => void) => Promise<T>): Promise<T> {
  if (off()) return run(() => undefined);
  return withSpan(`cache ${name}`, { attributes: { "whippet.cache.name": name } }, (span) =>
    run((state) => {
      span?.setAttribute("whippet.cache.result", state);
      if (metricsOn()) cacheLookups().add(1, { "whippet.cache.name": name, "whippet.cache.result": state });
    }),
  );
}

/**
 * Queues a job in a producer span and hands the trace context to `add`, to store with the job.
 *
 * @example
 * ```ts
 * const result = await traceEnqueue(job.name, queue, (trace) => backend.add({ ...job, trace }, now));
 * ```
 */
export async function traceEnqueue<T extends { readonly id: string }>(
  name: string,
  queue: string,
  add: (trace: string | undefined) => Promise<T>,
): Promise<T> {
  if (!tracingOn()) return add(undefined);
  return withSpan(
    `send ${queue}`,
    {
      kind: SpanKind.producer,
      attributes: {
        "messaging.system": "whippet",
        "messaging.operation.type": "send",
        "messaging.operation.name": "enqueue",
        "messaging.destination.name": queue,
        "whippet.job.name": name,
      },
    },
    async (span) => {
      const result = await add(span === undefined ? undefined : formatTraceparent(span.context));
      span?.setAttribute("messaging.message.id", result.id);
      return result;
    },
  );
}

const jobsProcessed = () =>
  counter("whippet.jobs.processed", { description: "Jobs run, by job and outcome.", unit: "{job}" });
const jobDuration = () => histogram("whippet.jobs.duration", { description: "How long a job run took.", unit: "s" });

/**
 * Runs a job in a consumer span of a new trace, linked to the span that queued it (decision 0728), and counts the
 * outcome: `done`, `retried` or `failed`.
 *
 * @example
 * ```ts
 * return traceJob(record, () => runIt(record));
 * ```
 */
export async function traceJob(
  record: {
    readonly id: string;
    readonly name: string;
    readonly queue: string;
    readonly attempts: number;
    readonly trace?: string | undefined;
  },
  run: () => Promise<"done" | "retried" | "failed">,
): Promise<"done" | "retried" | "failed"> {
  if (off()) return run();
  const link = parseTraceparent(record.trace);
  const span = startSpan(`process ${record.queue}`, {
    kind: SpanKind.consumer,
    parent: null,
    ...(link === null ? {} : { links: [{ ...link, traceState: null }] }),
    attributes: {
      "messaging.system": "whippet",
      "messaging.operation.type": "process",
      "messaging.destination.name": record.queue,
      "messaging.message.id": record.id,
      "whippet.job.name": record.name,
      "whippet.job.attempt": record.attempts,
    },
  });
  const started = now();
  let outcome: "done" | "retried" | "failed" = "failed";
  try {
    outcome = await runInSpan(span, run);
    return outcome;
  } catch (error) {
    span?.recordError(error);
    throw error;
  } finally {
    span?.setAttribute("whippet.job.outcome", outcome);
    if (outcome !== "done") span?.setStatus(2, outcome);
    span?.end();
    if (metricsOn()) {
      jobsProcessed().add(1, { "whippet.job.name": record.name, "whippet.job.outcome": outcome });
      jobDuration().record((now() - started) / 1000, {
        "whippet.job.name": record.name,
        "whippet.job.outcome": outcome,
      });
    }
  }
}

/**
 * Runs `fn` in an internal span when tracing is on; for loads, render, middleware, live actions, server routes and
 * email sends. `links` are spans that caused this one without being its parent, such as the publish behind a live
 * refresh (decision 0764).
 *
 * @example
 * ```ts
 * await traced("render", { "whippet.page": entry.path }, () => render());
 * ```
 */
export function traced<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: () => Promise<T>,
  kind: (typeof SpanKind)[keyof typeof SpanKind] = SpanKind.internal,
  links: readonly SpanContext[] = [],
): Promise<T> {
  if (!tracingOn()) return fn();
  return withSpan(name, { kind, attributes, ...(links.length === 0 ? {} : { links }) }, fn);
}
