/**
 * Turns TypeScript diagnostics into Whippet diagnostics at `.whip` positions, with Whippet wording for the
 * errors a template author meets most: unknown props, missing props and unhandled `@match` cases
 * (decision 0054).
 */
import ts from "typescript";
import { positionAt } from "../compiler/codegen/positions";
import type { File } from "../compiler/ast";
import type { Diagnostic, DiagnosticCode, Span } from "../compiler/diagnostics";
import { closest } from "../compiler/parse/suggest";
import { mapShadowRange, type MappedRange, type ShadowMapping } from "../compiler/shadow";
import type { ShadowFile } from "./host";

// "Declared but never used" in generated scaffold, such as built-ins a component does not use.
const UNUSED = new Set([6133, 6138, 6192, 6196, 6198, 6199, 6205]);
const UNKNOWN_PROPERTY = new Set([2353, 2561]);
const MISSING_PROPERTY = new Set([2741, 2739, 2740]);
const NOT_ASSIGNABLE_ARGUMENT = 2345;
const NOT_ASSIGNABLE = 2322;
const NO_PROPERTY = 2339;
const CANNOT_FIND_NAME = 2304;
const ASSIGN_TO_FUNCTION = 2630;
// What is left after the cases of a `@match` over a wide type such as `string`: that needs no case per value.
const WIDE_TYPES = new Set(["string", "number", "bigint", "symbol", "object", "unknown", "any", "{}"]);

interface Described {
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly suggestion?: string;
}

// Shadow names that would puzzle a reader of the message.
function message(diagnostic: ts.Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n").replaceAll("$$Props", "Props");
}

/** Every message in a diagnostic's chain with its code, outermost first. */
function chain(text: string | ts.DiagnosticMessageChain, code: number): { code: number; text: string }[] {
  if (typeof text === "string") return [{ code, text }];
  return [{ code: text.code, text: text.messageText }, ...(text.next ?? []).flatMap((next) => chain(next, next.code))];
}

function span(source: string, start: number, end: number): Span {
  return { start: positionAt(source, start), end: positionAt(source, end) };
}

/** The last mapping that starts before `offset`, for scaffold errors that would otherwise be lost. */
function nearest(mappings: readonly ShadowMapping[], offset: number): MappedRange | null {
  let found: ShadowMapping | null = null;
  for (const mapping of mappings) {
    if (mapping.shadowStart > offset) break;
    found = mapping;
  }
  return found === null ? null : { start: found.sourceStart, end: found.sourceEnd, mapping: found };
}

function quotedList(names: readonly string[]): string {
  return names.map((name) => `"${name}"`).join(", ");
}

function describeProps(diagnostic: ts.Diagnostic, text: string, component: string, name: string): Described | null {
  // A component without props takes `Record<string, never>`, so any prop is "not assignable to never".
  const toNever = diagnostic.code === NOT_ASSIGNABLE && text.endsWith("to type 'never'.");
  if (UNKNOWN_PROPERTY.has(diagnostic.code) || toNever) {
    const suggestion = /Did you mean to write '([^']+)'\?/.exec(text)?.[1];
    const described = { code: "WHIP5002", message: `${component} has no prop named "${name}".` } as const;
    return suggestion === undefined ? described : { ...described, suggestion: `Did you mean "${suggestion}"?` };
  }
  // An object literal argument reports "Argument of type ... is not assignable" with the missing props
  // further down the message chain.
  const missing = chain(diagnostic.messageText, diagnostic.code).find((entry) => MISSING_PROPERTY.has(entry.code));
  if (missing === undefined) return null;
  const one = /^Property '([^']+)' is missing/.exec(missing.text)?.[1];
  // "...is missing the following properties from type '{...}': a, b" (2740 ends with "and N more.").
  const many = /: ([\w$, ]+?)(?:, and \d+ more)?\.?$/.exec(missing.text)?.[1];
  const names = one === undefined ? (many?.split(", ") ?? []) : [one];
  const list = names.length === 0 ? "" : ` ${quotedList(names)}`;
  return {
    code: "WHIP5003",
    message: `${component} is missing the required prop${names.length === 1 ? "" : "s"}${list}.`,
    suggestion: "Pass every prop that has no default value.",
  };
}

/**
 * WHIP3003 (decision 0851). The slot names come from the type TypeScript names: `'"actions" | "footer"'`, or
 * `'never'` for a component that renders no slot.
 */
function describeSlot(text: string, component: string, name: string): Described {
  const type = /parameter of type '(.*)'\.?$/m.exec(text)?.[1] ?? "";
  const slots = [...type.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1] ?? "");
  const message = `${component} has no slot named "${name}".`;
  if (slots.length === 0) {
    return {
      code: "WHIP3003",
      message: `${message} It renders no named slot.`,
      suggestion: `Add \`@render ${name}\` to ${component}, or pass the content as its default content.`,
    };
  }
  const near = closest(name, slots);
  return {
    code: "WHIP3003",
    message: `${message} It renders ${quotedList(slots)}.`,
    suggestion:
      near === null ? `Use one of its slots, or add \`@render ${name}\` to ${component}.` : `Did you mean "${near}"?`,
  };
}

/** The names a template declares in its sections: props, loads, state, fetches, stores and actions. */
function declaredNames(tree: File): string[] {
  const names = [
    ...(tree.props?.props ?? []),
    ...(tree.route?.loads ?? []),
    ...(tree.client?.states ?? []),
    ...(tree.client?.fetches ?? []),
    ...(tree.client?.stores ?? []),
  ].map((declaration) => declaration.name);
  for (const declaration of tree.server?.declarations ?? []) {
    if ("name" in declaration) names.push(declaration.name);
  }
  return names;
}

/**
 * "Cannot find name" (TS2304) in a template: TypeScript suggests only names of the generated scope, so a
 * misspelled prop or a `state` written without its `@client` or `@server` section gets a Whippet suggestion.
 */
function describeUnknownName(diagnostic: ts.Diagnostic, text: string, tree: File): Described | null {
  if (diagnostic.code === ASSIGN_TO_FUNCTION) {
    // `open`, `close`, `name` and `status` are also globals of the browser, so a handler such as
    // `on:click={open = !open}` without its `@client` state finds `window.open` instead of "cannot find name".
    const global = /^Cannot assign to '([^']+)' because it is a function/.exec(text)?.[1];
    if (global === undefined || declaredNames(tree).includes(global)) return null;
    return {
      code: "WHIP5001",
      message: `${text} (TS${String(diagnostic.code)})`,
      suggestion:
        `This template does not declare \`${global}\`, so this is the browser's global \`${global}\`. ` +
        `Declare it as \`state ${global} = ...\` under \`@client\`.`,
    };
  }
  if (diagnostic.code !== CANNOT_FIND_NAME) return null;
  const name = /^Cannot find name '([^']+)'/.exec(text)?.[1];
  if (name === undefined) return null;
  const near = closest(name, declaredNames(tree));
  const suggestion =
    near === null
      ? `Declare \`${name}\` before using it: in \`@props\`, as \`load ${name} = ...\` under \`@route\`, ` +
        `as \`state ${name} = ...\` under \`@client\` or \`@server\`, or with \`@import\`.`
      : `Did you mean "${near}"?`;
  return { code: "WHIP5001", message: `${text} (TS${String(diagnostic.code)})`, suggestion };
}

function describeMatch(diagnostic: ts.Diagnostic, text: string): Described | null | "skip" {
  // With every case handled, `shape` in `$never(shape.kind)` is `never` itself and has no properties.
  if (diagnostic.code === NO_PROPERTY && text.endsWith("on type 'never'.")) return "skip";
  if (diagnostic.code !== NOT_ASSIGNABLE_ARGUMENT) return null;
  const left = /^Argument of type '(.+)' is not assignable to parameter of type 'never'/.exec(text)?.[1];
  if (left === undefined) return null;
  if (WIDE_TYPES.has(left)) return "skip";
  return {
    code: "WHIP3002",
    message: `This @match does not handle ${left}.`,
    suggestion: "Add an @case for each missing value, or an @default.",
  };
}

/**
 * Maps one TypeScript diagnostic of a shadow to the `.whip` file. Returns `null` for diagnostics that only
 * concern generated scaffold.
 *
 * @example
 * ```ts
 * const mapped = program.getSemanticDiagnostics(sourceFile).map((d) => mapShadowDiagnostic(d, file));
 * ```
 */
export function mapShadowDiagnostic(diagnostic: ts.Diagnostic, file: ShadowFile): Diagnostic | null {
  const start = diagnostic.start ?? 0;
  const end = start + (diagnostic.length ?? 0);
  const text = message(diagnostic);
  let range: { readonly start: number; readonly end: number; readonly mapping: ShadowMapping | null } | null =
    mapShadowRange(file.shadow.mappings, start, end);
  if (range === null) {
    if (UNUSED.has(diagnostic.code)) return null;
    range = nearest(file.shadow.mappings, start) ?? { start: 0, end: 0, mapping: null };
  }
  const role = range.mapping?.role;
  // An unknown option of a transition is WHIP3019 from analysis, with a suggestion; once is enough.
  if (role?.kind === "options" && UNKNOWN_PROPERTY.has(diagnostic.code)) return null;
  const name = file.source.slice(range.start, range.end);
  let described: Described | null = null;
  if (role?.kind === "props") described = describeProps(diagnostic, text, role.component, name);
  if (role?.kind === "slot") described = describeSlot(text, role.component, role.name);
  if (role?.kind === "live") {
    described = {
      code: "WHIP5004",
      message: `${role.component} is a live component, and a live component cannot render another one.`,
      suggestion: "Render it next to this component, or remove `@server` from one of them.",
    };
  }
  if (role?.kind === "store") {
    described = {
      code: "WHIP5005",
      message: `\`${role.name}\` is not a store: a \`store\` line needs a value made with \`store(...)\` from whippet-lang/client.`,
      suggestion: `Declare it in a TypeScript module: \`export const ${role.name} = store("${role.name}", { ... });\`.`,
    };
  }
  if (role?.kind === "part") {
    described = {
      code: "WHIP5007",
      message: `${role.component} is not a part of ${role.parent}: ${role.parent} has a \`children:\` line, and its content is made of the components listed there.`,
      suggestion: `Use one of ${role.parent}'s parts, or put ${role.component} inside one of them.`,
    };
  }
  if (role?.kind === "transition") {
    described = {
      code: "WHIP5006",
      message: `\`${role.name}\` is not a transition: \`transition:use\` needs a value made with \`defineTransition(...)\` from whippet-lang/client.`,
      suggestion: "Declare it in a TypeScript module: `export const swing = defineTransition({ keyframes: [...] });`.",
    };
  }
  if (role?.kind === "match") {
    const match = describeMatch(diagnostic, text);
    if (match === "skip") return null;
    described = match;
  }
  if (role === undefined || role.kind === "code") described ??= describeUnknownName(diagnostic, text, file.tree);
  described ??= { code: "WHIP5001", message: `${text} (TS${String(diagnostic.code)})` };
  return {
    ...described,
    severity: diagnostic.category === ts.DiagnosticCategory.Error ? "error" : "warning",
    span: span(file.source, range.start, range.end),
  };
}

/**
 * A TypeScript diagnostic in a `.ts` file as a Whippet diagnostic (WHIP5001), so it prints with a code frame.
 *
 * @example
 * ```ts
 * mapTsDiagnostic(diagnostic, sourceFile.text);
 * ```
 */
export function mapTsDiagnostic(diagnostic: ts.Diagnostic, source: string): Diagnostic {
  const start = diagnostic.start ?? 0;
  return {
    code: "WHIP5001",
    severity: diagnostic.category === ts.DiagnosticCategory.Error ? "error" : "warning",
    message: `${message(diagnostic)} (TS${String(diagnostic.code)})`,
    span: span(source, start, start + (diagnostic.length ?? 0)),
  };
}
