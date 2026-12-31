/**
 * The icon half of the Bun loader (decision 0463). The compiler stays pure, so the loader finds every
 * `Icon(name="set:icon")` call of a template that imports `Icon` from `whippet-lang/icons`, looks each name up in
 * the installed Iconify sets, reports unknown names (WHIP3020) and names that are not text (WHIP3021) at their exact
 * position, and appends the icons the template uses to its compiled module.
 */
import { fileURLToPath } from "node:url";
import type { AttributeNode, ComponentCall, MarkupNode } from "../compiler/ast";
import type { Diagnostic, Span } from "../compiler/diagnostics";
import { parse } from "../compiler/index";
import { lookupIcon, type IconData } from "./sets";

/** The entry point templates import `Icon` from. */
export const ICONS_MODULE = "whippet-lang/icons";

// Compiled templates import the record by its path, like the runtime (decision 0031), so it is one instance.
const REGISTRY_PATH = fileURLToPath(new URL("./registry.ts", import.meta.url)).replaceAll("\\", "/");

/**
 * What {@link templateIcons} found: problems to report and the code to append to the compiled module.
 *
 * @example
 * ```ts
 * const result: TemplateIcons = { diagnostics: [], code: "" };
 * ```
 */
export interface TemplateIcons {
  readonly diagnostics: readonly Diagnostic[];
  readonly code: string;
}

/** The local names `Icon` is imported under: `{ Icon }` or `{ Icon as Glyph }`. */
function localNames(statement: string): string[] {
  const list = /\{([^}]*)\}/.exec(statement)?.[1] ?? "";
  const names: string[] = [];
  for (const part of list.split(",")) {
    const match = /^\s*Icon(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(part);
    if (match !== null) names.push(match[1] ?? "Icon");
  }
  return names;
}

function children(node: MarkupNode): readonly MarkupNode[] {
  switch (node.kind) {
    case "Element":
    case "LocalComponent":
      return node.children;
    case "ComponentCall":
      return [...node.children, ...node.slots.flatMap((slot) => slot.children)];
    case "If":
      return node.branches.flatMap((branch) => branch.children);
    case "For":
      return [...node.children, ...(node.empty ?? [])];
    case "Await":
      return [...node.children, ...(node.pending ?? []), ...(node.catch?.children ?? [])];
    case "Match":
      return [...node.cases.flatMap((item) => item.children), ...(node.defaultCase ?? [])];
    default:
      return [];
  }
}

function* calls(nodes: readonly MarkupNode[], names: ReadonlySet<string>): Generator<ComponentCall> {
  for (const node of nodes) {
    if (node.kind === "ComponentCall" && names.has(node.name)) yield node;
    yield* calls(children(node), names);
  }
}

const error = (code: "WHIP3020" | "WHIP3021", message: string, span: Span, suggestion: string): Diagnostic => ({
  code,
  severity: "error",
  message,
  span,
  suggestion,
});

/** The literal text of a `name="..."` attribute, or `null` for an expression or interpolated text. */
function literal(attribute: AttributeNode): string | null {
  if (attribute.kind !== "Attribute" || attribute.value?.kind !== "Template") return null;
  const [part, ...rest] = attribute.value.parts;
  return typeof part === "string" && rest.length === 0 ? part : null;
}

/**
 * Checks the icons of one template and returns the problems and the code that records its icons. Templates that do
 * not import `Icon` are not parsed again.
 *
 * @example
 * ```ts
 * const icons = templateIcons(source, "app/pages/index.whip", root);
 * if (icons.diagnostics.length === 0) code += icons.code;
 * ```
 */
export function templateIcons(source: string, filename: string, root: string): TemplateIcons {
  if (!source.includes(ICONS_MODULE)) return { diagnostics: [], code: "" };
  const { file } = parse(source, filename);
  const names = new Set(
    file.imports
      .filter((item) => item.source === ICONS_MODULE && !item.typeOnly)
      .flatMap((item) => localNames(item.statement.code)),
  );
  if (names.size === 0) return { diagnostics: [], code: "" };
  const diagnostics: Diagnostic[] = [];
  const icons: Record<string, IconData> = {};
  for (const call of calls(file.body, names)) {
    const attribute = call.attributes.find((item) => item.kind === "Attribute" && item.name === "name");
    const name = attribute === undefined ? null : literal(attribute);
    if (attribute === undefined || name === null) {
      diagnostics.push(
        error(
          "WHIP3021",
          `${call.name} needs its name written in quotes, so the icon can be inlined when the template compiles.`,
          attribute?.span ?? call.nameSpan,
          'Write name="lucide:check". For an icon that depends on data, use @if or @match with one Icon per name.',
        ),
      );
      continue;
    }
    const found = lookupIcon(name, root);
    if (found.kind === "found") {
      icons[name] = found.icon;
      continue;
    }
    const span = attribute.span;
    if (found.kind === "invalid-name") {
      diagnostics.push(
        error("WHIP3020", `"${name}" is not an icon name.`, span, 'Write the set and the icon: name="lucide:check".'),
      );
    } else if (found.kind === "unknown-set") {
      diagnostics.push(
        error("WHIP3020", `The icon set of "${name}" is not installed.`, span, `Run bun add -d ${found.packageName}.`),
      );
    } else {
      const prefix = name.slice(0, name.indexOf(":"));
      diagnostics.push(
        error(
          "WHIP3020",
          `The set "${prefix}" has no icon "${name.slice(prefix.length + 1)}".`,
          span,
          found.suggestion === null
            ? `Look the name up at https://icones.js.org/collection/${prefix}.`
            : `Did you mean "${prefix}:${found.suggestion}"?`,
        ),
      );
    }
  }
  if (diagnostics.length > 0 || Object.keys(icons).length === 0) return { diagnostics, code: "" };
  const code =
    `\nimport { addIcons as __whippetAddIcons } from ${JSON.stringify(REGISTRY_PATH)};\n` +
    `__whippetAddIcons(${JSON.stringify(icons)});\n`;
  return { diagnostics, code };
}
