/**
 * Builds shadow TypeScript text and its mapping table at the same time, so every mapped range is recorded at
 * the exact offset where it is written.
 *
 * Embedded code is copied from the `.whip` source as written, not from the dedented `Code.code`. Leading
 * spaces on continuation lines mean nothing to TypeScript outside strings, and inside strings the parser
 * already kept them, so the copy is equivalent code and maps one to one (decision 0050).
 */
import type { Code, ComponentCall } from "../ast";

/**
 * Why a mapped range exists, when a type error there deserves a Whippet-specific message.
 * `props` marks the props object of a component call; `match` marks the exhaustiveness check of `@match`;
 * `live` marks a component called inside a live component, which must not be live itself (WHIP5004); `store` marks
 * the name of a `store` line, which must be a store (WHIP5005); `transition` marks the value of `transition:use`,
 * which must be a `defineTransition` result (WHIP5006); `options` marks a transition's options, whose unknown names
 * analysis already reports (WHIP3019); `slot` marks the name of an `@slot`, which the callee must render (WHIP3003).
 *
 * @example
 * ```ts
 * const role: MappingRole = { kind: "props", component: "Card" };
 * ```
 */
export type MappingRole =
  | { readonly kind: "props"; readonly component: string }
  | { readonly kind: "slot"; readonly component: string; readonly name: string }
  | { readonly kind: "live"; readonly component: string }
  | { readonly kind: "store"; readonly name: string }
  | { readonly kind: "transition"; readonly name: string }
  | { readonly kind: "part"; readonly component: string; readonly parent: string }
  | { readonly kind: "options" }
  | { readonly kind: "match" }
  | { readonly kind: "code" };

/**
 * One range of shadow text and the `.whip` range it stands for. When both lengths are equal the range maps
 * character by character; otherwise any position inside maps to the whole source range.
 *
 * @example
 * ```ts
 * const mapping: ShadowMapping = { shadowStart: 120, shadowEnd: 125, sourceStart: 30, sourceEnd: 35, role: { kind: "code" } };
 * ```
 */
export interface ShadowMapping {
  readonly shadowStart: number;
  readonly shadowEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly role: MappingRole;
}

/** Mutable state of one shadow being written. */
export interface Emitter {
  readonly source: string;
  readonly chunks: string[];
  readonly mappings: ShadowMapping[];
  length: number;
  /** Shared counter for generated names such as `$$m1`. */
  next: number;
  /** The file has `@server`: component calls are checked not to be live, and bindings are typed. */
  live: boolean;
  /** The call whose content a call is written directly in, which may collect it as a part (decision 0690). */
  readonly parents: Map<ComponentCall, ComponentCall>;
}

const CODE: MappingRole = { kind: "code" };

/** A fresh emitter for `source`. */
export function createEmitter(source: string): Emitter {
  return { source, chunks: [], mappings: [], length: 0, next: 0, live: false, parents: new Map() };
}

/** Appends unmapped scaffold text. */
export function emit(e: Emitter, text: string): void {
  e.chunks.push(text);
  e.length += text.length;
}

/** Appends `text` that stands for the source range `[start, end)`. */
export function emitMapped(e: Emitter, text: string, start: number, end: number, role: MappingRole = CODE): void {
  e.mappings.push({
    shadowStart: e.length,
    shadowEnd: e.length + text.length,
    sourceStart: start,
    sourceEnd: end,
    role,
  });
  emit(e, text);
}

/** Appends the source text of `[start, end)` unchanged, mapped one to one. */
export function emitSource(e: Emitter, start: number, end: number, role: MappingRole = CODE): void {
  emitMapped(e, e.source.slice(start, end), start, end, role);
}

/** Appends embedded code as written in the source, mapped one to one. */
export function emitCode(e: Emitter, code: Code, role: MappingRole = CODE): void {
  emitSource(e, code.span.start.offset, code.span.end.offset, role);
}

/**
 * Appends embedded code as a parenthesized expression. The line break before `)` keeps a trailing `//`
 * comment in the code from swallowing the parenthesis.
 */
export function emitExpression(e: Emitter, code: Code, role: MappingRole = CODE): void {
  // The parentheses map to the edges of the code, because TypeScript reports some errors, such as a `case`
  // that cannot match, at the parenthesized expression.
  const { start, end } = code.span;
  emitMapped(e, "(", start.offset, start.offset, role);
  emitCode(e, code, role);
  emitMapped(e, "\n)", end.offset, end.offset, role);
}

/** A generated name that cannot clash with user code: user code never starts names with `$$`. */
export function fresh(e: Emitter, base: string): string {
  e.next += 1;
  return `$$${base}${String(e.next)}`;
}

/** Offset of `name` as a whole word at or after `from` in the source, or -1. */
export function findName(source: string, name: string, from: number, to: number): number {
  const pattern = new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`, "g");
  pattern.lastIndex = from;
  const match = pattern.exec(source);
  return match !== null && match.index < to ? match.index : -1;
}

/** Appends a declared name, mapped to its first occurrence inside `[from, to)` when it can be found. */
export function emitName(e: Emitter, name: string, from: number, to: number): void {
  const at = findName(e.source, name, from, to);
  if (at === -1) emit(e, name);
  else emitMapped(e, name, at, at + name.length);
}
