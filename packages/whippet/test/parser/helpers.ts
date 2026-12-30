import { expect } from "bun:test";
import type { Code, File, MarkupNode, Template } from "../../src/compiler/ast";
import type { Diagnostic, Span } from "../../src/compiler/diagnostics";
import { parse } from "../../src/compiler/parser";

/** Parses a source that must have no diagnostics and returns its file node. */
export function parseOk(source: string): File {
  const { file, diagnostics } = parse(source, "test.whip");
  expect(diagnostics.map(describe)).toEqual([]);
  return file;
}

/** Parses and returns the diagnostics as `CODE line:column` strings. */
export function errors(source: string): string[] {
  return parse(source, "test.whip").diagnostics.map(describe);
}

/** Parses and returns the full diagnostics. */
export function diagnosticsOf(source: string): Diagnostic[] {
  return parse(source, "test.whip").diagnostics;
}

export function describe(d: Diagnostic): string {
  return `${d.code} ${String(d.span.start.line)}:${String(d.span.start.column)}`;
}

/** The first body node, narrowed to `kind`. */
export function first<K extends MarkupNode["kind"]>(source: string, kind: K): Extract<MarkupNode, { kind: K }> {
  const node = parseOk(source).body[0];
  expect(node?.kind).toBe(kind);
  // Checked by the expectation above.
  return node as Extract<MarkupNode, { kind: K }>;
}

/** The source text a `Code` node was taken from. */
export function sliceOf(source: string, code: Code): string {
  return source.slice(code.span.start.offset, code.span.end.offset);
}

/** A template as a compact string, with expressions in braces. */
export function templateText(template: Template): string {
  return template.parts.map((part) => (typeof part === "string" ? part : `{${part.code}}`)).join("");
}

/** Replaces spans by `line:col-line:col` and Code nodes by their text, for readable snapshots. */
export function compact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(compact);
  if (value === null || typeof value !== "object") return value;
  if (isCode(value)) return `«${value.code}»`;
  if (isSpan(value)) {
    const { start, end } = value;
    return `${String(start.line)}:${String(start.column)}-${String(end.line)}:${String(end.column)}`;
  }
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (key !== "lineStarts") out[key] = compact(field);
  }
  return out;
}

function isCode(value: object): value is Code {
  return "kind" in value && value.kind === "Code";
}

function isSpan(value: object): value is Span {
  return "start" in value && "end" in value && typeof value.start === "object";
}
