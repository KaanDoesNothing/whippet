/**
 * The syntax tree of a template as an indented outline, one node per line, for the playground and for the docs'
 * "syntax tree" views. It walks the plain data of `ast.ts` generically, so a new node kind shows up without a change
 * here. Spans are left out: they are positions, not structure.
 */
import type { ast } from "whippet-lang/compiler";

type Data = Readonly<Record<string, unknown>>;

const isData = (value: unknown): value is Data => typeof value === "object" && value !== null;

/** Fields that are positions or bookkeeping, not structure. */
const SKIPPED = new Set(["kind", "span", "nameSpan", "lineStarts"]);

/** Lists whose items read as the node's own children; any other list of nodes gets a heading line. */
const DIRECT = new Set([
  "body",
  "children",
  "imports",
  "props",
  "loads",
  "declarations",
  "params",
  "states",
  "stores",
  "attributes",
  "slots",
  "branches",
  "cases",
]);

/** Names for the items of lists whose nodes have no `kind`. */
const UNNAMED: Readonly<Record<string, string>> = { branches: "Branch", cases: "Case" };

const isCode = (value: unknown): value is ast.Code => isData(value) && value.kind === "Code";
const isTemplate = (value: unknown): value is ast.Template => isData(value) && value.kind === "Template";

/** Long code is cut so one line stays one node. */
function short(text: string): string {
  const flat = text.replace(/\s*\n\s*/g, " ");
  return flat.length > 60 ? `${flat.slice(0, 57)}...` : flat;
}

function templateText(template: ast.Template): string {
  return template.parts.map((part) => (typeof part === "string" ? part : `{${part.code}}`)).join("");
}

/** A field written on the node's own line, or `null` when the field is a child node or list. */
function inline(key: string, value: unknown): string | null {
  if (value === null || value === undefined || value === false) return null;
  if (value === true) return key;
  if (typeof value === "string") return `${key}=${JSON.stringify(short(value))}`;
  if (typeof value === "number") return `${key}=${String(value)}`;
  if (isCode(value)) return `${key}={${short(value.code)}}`;
  if (isTemplate(value)) return `${key}=${JSON.stringify(short(templateText(value)))}`;
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value.length === 0 ? null : `${key}=[${value.join(", ")}]`;
  }
  return null;
}

function walk(node: Data, label: string, depth: number, lines: string[]): void {
  const fields: string[] = [];
  const children: [string, unknown][] = [];
  for (const [key, value] of Object.entries(node)) {
    if (SKIPPED.has(key)) continue;
    const text = inline(key, value);
    if (text !== null) fields.push(text);
    else if (isData(value)) children.push([key, value]);
  }
  lines.push(`${"  ".repeat(depth)}${[label, ...fields].join(" ")}`);
  for (const [key, value] of children) {
    if (Array.isArray(value)) {
      const items: readonly unknown[] = value;
      if (items.length === 0) continue;
      // A second list of nodes, such as the `@empty` branch of a loop, gets a heading line so it does not read
      // as more children.
      const nested = !DIRECT.has(key);
      if (nested) lines.push(`${"  ".repeat(depth + 1)}${key}:`);
      for (const item of items) {
        if (!isData(item)) continue;
        // Branches and cases have no kind of their own; they are named after their list.
        const name = typeof item.kind === "string" ? item.kind : (UNNAMED[key] ?? key);
        walk(item, name, depth + (nested ? 2 : 1), lines);
      }
    } else if (isData(value)) {
      walk(value, typeof value.kind === "string" ? `${key}: ${value.kind}` : key, depth + 1, lines);
    }
  }
}

/**
 * The outline of a parsed file: one line per node, indented by depth, with its scalar fields and embedded code.
 *
 * @example
 * ```ts
 * outline(parse("p Hi {name}", "A.whip").file);
 * // "File\n  Element name=\"p\"\n    Text source=\"inline\" content=\"Hi {name}\""
 * ```
 */
export function outline(file: ast.File): string {
  const lines: string[] = [];
  // `ast.File` is an interface of read-only fields; walking it as a record is how its fields are listed generically.
  walk(file as unknown as Data, "File", 0, lines);
  return lines.join("\n");
}
