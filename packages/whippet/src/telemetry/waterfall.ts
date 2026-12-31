/**
 * The DevTools waterfall of a request (decision 0729): its spans in start order, each with its depth in the tree,
 * its offset from the first span and its duration, in milliseconds.
 */
import type { Attributes, FinishedSpan } from "./tracer";

/**
 * One row of the waterfall.
 *
 * @example
 * ```ts
 * const row: WaterfallRow = { name: "SELECT users", depth: 2, start: 1.2, ms: 0.4, error: false, attributes: {} };
 * ```
 */
export interface WaterfallRow {
  readonly name: string;
  readonly depth: number;
  /** Milliseconds after the first span started. */
  readonly start: number;
  readonly ms: number;
  readonly error: boolean;
  readonly attributes: Attributes;
}

const round = (ms: number): number => Math.round(ms * 100) / 100;

/**
 * The rows of a trace's spans: parents before their children, siblings in start order. A span whose parent is not
 * among `spans` (a remote parent) is a root.
 *
 * @example
 * ```ts
 * waterfall(recentSpans(traceId)).map((row) => `${"  ".repeat(row.depth)}${row.name} ${String(row.ms)} ms`);
 * ```
 */
export function waterfall(spans: readonly FinishedSpan[]): WaterfallRow[] {
  if (spans.length === 0) return [];
  const ids = new Set(spans.map((span) => span.spanId));
  const children = new Map<string | null, FinishedSpan[]>();
  for (const span of spans) {
    const parent = span.parentSpanId !== null && ids.has(span.parentSpanId) ? span.parentSpanId : null;
    const list = children.get(parent) ?? [];
    list.push(span);
    children.set(parent, list);
  }
  const origin = Math.min(...spans.map((span) => span.startTime));
  const rows: WaterfallRow[] = [];
  const visit = (parent: string | null, depth: number): void => {
    const list = [...(children.get(parent) ?? [])].sort((a, b) => a.startTime - b.startTime);
    for (const span of list) {
      rows.push({
        name: span.name,
        depth,
        start: round(span.startTime - origin),
        ms: round(span.endTime - span.startTime),
        error: span.status.code === 2,
        attributes: span.attributes,
      });
      visit(span.spanId, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}
