/**
 * Completion: directives, element names, attributes and components from Whippet's own knowledge; props of a
 * component call and everything inside embedded code (including `t.` schemas) from TypeScript, asked at the
 * matching place in the shadow.
 */
import ts from "typescript";
import { CompletionItemKind, InsertTextFormat, type CompletionItem, type Range } from "vscode-languageserver";
import type { TextDocument } from "vscode-languageserver-textdocument";
import { completionContext } from "./context";
import { BOOLEAN_ATTRIBUTES, ELEMENT_ATTRIBUTES, ELEMENTS, EVENTS, GLOBAL_ATTRIBUTES } from "./html";
import { cleanTypeText } from "./hover";
import { mapSourceOffset, type ast } from "./whippet";
import type { WhipState } from "./workspace";

/** What a TypeScript completion item carries to `completionItem/resolve`. */
export interface TsItemData {
  readonly path: string;
  readonly offset: number;
  readonly name: string;
  readonly source?: string;
  readonly data?: ts.CompletionEntryData;
}

interface Directive {
  readonly name: string;
  readonly snippet: string;
  readonly detail: string;
  /** Sections go at the top of a file, unindented. */
  readonly section?: true;
}

const DIRECTIVES: readonly Directive[] = [
  { name: "@import", snippet: '@import $1 from "$2"', detail: "Import a component, a type or a value", section: true },
  { name: "@props", snippet: "@props\n  $0", detail: "Declare the props the component takes", section: true },
  { name: "@route", snippet: "@route\n  $0", detail: "Params, query and loads of a page", section: true },
  { name: "@server", snippet: "@server\n  $0", detail: "Server state, loads and actions", section: true },
  { name: "@client", snippet: "@client\n  $0", detail: "Client state", section: true },
  { name: "@style", snippet: "@style\n  $0", detail: "Scoped styles", section: true },
  { name: "@if", snippet: "@if $1", detail: "Render when a condition holds" },
  { name: "@else if", snippet: "@else if $1", detail: "Another branch of @if" },
  { name: "@else", snippet: "@else", detail: "The last branch of @if" },
  { name: "@for", snippet: "@for ${1:item} in ${2:items} key ${3:item.id}", detail: "Repeat for each item" },
  { name: "@empty", snippet: "@empty", detail: "Rendered when @for has no items" },
  { name: "@await", snippet: "@await ${1:value}", detail: "Show a deferred load when it is ready" },
  { name: "@pending", snippet: "@pending", detail: "Shown while @await loads on a streamed page" },
  { name: "@catch", snippet: "@catch ${1:error}", detail: "Shown when the value of @await fails" },
  { name: "@match", snippet: "@match $1", detail: "Branch on a value" },
  { name: "@case", snippet: '@case "$1"', detail: "A branch of @match" },
  { name: "@default", snippet: "@default", detail: "The fallback branch of @match" },
  { name: "@let", snippet: "@let ${1:name} = $2", detail: "Name a value" },
  { name: "@html", snippet: "@html $1", detail: "Write HTML without escaping" },
  {
    name: "@children",
    snippet: "@children",
    detail: "The content a caller passed, or a part's: @children part.content",
  },
  { name: "@slot", snippet: "@slot ${1:name}", detail: "Content for a named slot of a component" },
  { name: "@render", snippet: "@render ${1:name}", detail: "Render a named slot" },
  { name: "@component", snippet: "@component ${1:Name}($2)", detail: "A component local to this file" },
  { name: "@markdown", snippet: "@markdown\n  $0", detail: "Markdown rendered at compile time" },
  { name: "@doctype", snippet: "@doctype", detail: "<!doctype html>" },
  { name: "@whippetHead", snippet: "@whippetHead", detail: "Styles and scripts Whippet adds to the head" },
];

const SECTION_KEYWORDS = {
  server: ["state", "load", "action", "guard", "listen", "refresh"],
  client: ["state", "store", "fetch"],
  route: ["params", "query", "load"],
  // The `children:` line of a compound component (decision 0690); prop names are the author's own.
  props: ["children"],
} as const;

const KINDS: Partial<Record<string, CompletionItemKind>> = {
  [ts.ScriptElementKind.memberVariableElement]: CompletionItemKind.Field,
  [ts.ScriptElementKind.memberGetAccessorElement]: CompletionItemKind.Property,
  [ts.ScriptElementKind.memberFunctionElement]: CompletionItemKind.Method,
  [ts.ScriptElementKind.functionElement]: CompletionItemKind.Function,
  [ts.ScriptElementKind.localFunctionElement]: CompletionItemKind.Function,
  [ts.ScriptElementKind.variableElement]: CompletionItemKind.Variable,
  [ts.ScriptElementKind.localVariableElement]: CompletionItemKind.Variable,
  [ts.ScriptElementKind.letElement]: CompletionItemKind.Variable,
  [ts.ScriptElementKind.constElement]: CompletionItemKind.Constant,
  [ts.ScriptElementKind.parameterElement]: CompletionItemKind.Variable,
  [ts.ScriptElementKind.keyword]: CompletionItemKind.Keyword,
  [ts.ScriptElementKind.classElement]: CompletionItemKind.Class,
  [ts.ScriptElementKind.interfaceElement]: CompletionItemKind.Interface,
  [ts.ScriptElementKind.typeElement]: CompletionItemKind.TypeParameter,
  [ts.ScriptElementKind.enumElement]: CompletionItemKind.Enum,
  [ts.ScriptElementKind.moduleElement]: CompletionItemKind.Module,
  [ts.ScriptElementKind.alias]: CompletionItemKind.Variable,
  [ts.ScriptElementKind.string]: CompletionItemKind.Value,
};

function range(document: TextDocument, start: number, end: number): Range {
  return { start: document.positionAt(start), end: document.positionAt(end) };
}

/** Names a template can use as components: imports and local components that start with a capital letter. */
function componentsInScope(file: ast.File, source: string): string[] {
  const names = new Set<string>();
  for (const node of file.imports) {
    if (node.typeOnly) continue;
    const statement = source.slice(node.statement.span.start.offset, node.statement.span.end.offset);
    const head = /^@?import\s+([A-Za-z_$][\w$]*)?\s*,?\s*(?:\{([^}]*)\})?/.exec(statement);
    if (head?.[1] !== undefined) names.add(head[1]);
    for (const part of head?.[2]?.split(",") ?? []) {
      const local = /(?:\bas\s+)?([A-Za-z_$][\w$]*)\s*$/.exec(part.trim())?.[1];
      if (local !== undefined && !/^type\s/.test(part.trim())) names.add(local);
    }
  }
  const visit = (nodes: readonly ast.MarkupNode[]): void => {
    for (const node of nodes) {
      if (node.kind === "LocalComponent") names.add(node.name);
      if (node.kind === "Element" || node.kind === "ComponentCall" || node.kind === "LocalComponent") {
        visit(node.children);
      }
    }
  };
  visit(file.body);
  return [...names].filter((name) => /^[A-Z]/.test(name)).sort();
}

function tsItems(
  state: WhipState,
  path: string,
  shadowOffset: number,
  replace: Range,
  onlyMembers: boolean,
): CompletionItem[] {
  const found = state.service.getCompletionsAtPosition(state.shadowName, shadowOffset, {
    includeCompletionsWithInsertText: true,
    includeCompletionsForModuleExports: false,
  });
  if (found === undefined) return [];
  return found.entries
    .filter(
      (entry) =>
        !entry.name.startsWith("$$") && (!onlyMembers || entry.kind === ts.ScriptElementKind.memberVariableElement),
    )
    .map((entry): CompletionItem => {
      const data: TsItemData = {
        path,
        offset: shadowOffset,
        name: entry.name,
        ...(entry.source === undefined ? {} : { source: entry.source }),
        ...(entry.data === undefined ? {} : { data: entry.data }),
      };
      return {
        label: entry.name,
        kind: KINDS[entry.kind] ?? CompletionItemKind.Text,
        sortText: entry.sortText,
        textEdit: { range: replace, newText: entry.insertText ?? entry.name },
        ...(entry.kindModifiers?.includes("optional") === true ? { labelDetails: { detail: "?" } } : {}),
        data,
      };
    });
}

/** Props of the component call whose name starts at `headStart`, asked inside its props object in the shadow. */
function propItems(
  state: WhipState,
  path: string,
  headStart: number,
  replace: Range,
  offset: number,
): CompletionItem[] {
  const mappings = state.file.shadow.mappings;
  // On a prop name already typed, the name is mapped; ask there, so TypeScript filters by what is typed.
  const atKey = mapSourceOffset(mappings, offset);
  if (atKey?.mapping.role.kind === "props" && atKey.mapping.sourceStart !== headStart) {
    return tsItems(state, path, atKey.offset, replace, true).map((item) => asProp(item, replace));
  }
  // Otherwise ask just inside the `{` of `$$props(Name, {`, which maps to the component name.
  const brace = mappings.find(
    (mapping) =>
      mapping.role.kind === "props" &&
      mapping.sourceStart === headStart &&
      mapping.shadowEnd - mapping.shadowStart === 1,
  );
  if (brace === undefined) return [];
  return tsItems(state, path, brace.shadowEnd, replace, true).map((item) => asProp(item, replace));
}

function asProp(item: CompletionItem, replace: Range): CompletionItem {
  // A declared event (decision 0671) is the key `"on:name"` of the props type; it is written `on:name={...}`.
  const label = item.label.replace(/^"(.*)"$/, "$1");
  return {
    ...item,
    label,
    kind: label.startsWith("on:") ? CompletionItemKind.Event : CompletionItemKind.Property,
    insertTextFormat: InsertTextFormat.Snippet,
    textEdit: { range: replace, newText: `${label}={$1}` },
  };
}

function attributeItems(tag: string, replace: Range): CompletionItem[] {
  const names = [...(ELEMENT_ATTRIBUTES[tag] ?? []), ...GLOBAL_ATTRIBUTES];
  const items: CompletionItem[] = names.map((name, index) => ({
    label: name,
    kind: CompletionItemKind.Property,
    sortText: String(index).padStart(3, "0"),
    insertTextFormat: InsertTextFormat.Snippet,
    textEdit: { range: replace, newText: BOOLEAN_ATTRIBUTES.has(name) ? name : `${name}="$1"` },
  }));
  for (const event of EVENTS) {
    items.push({
      label: `on:${event}`,
      kind: CompletionItemKind.Event,
      sortText: `1${event}`,
      insertTextFormat: InsertTextFormat.Snippet,
      textEdit: { range: replace, newText: `on:${event}={$1}` },
    });
  }
  const whippet: [string, string, string][] = [
    ["bind:value", "bind:value={$1}", "Two-way binding of the value"],
    ["bind:checked", "bind:checked={$1}", "Two-way binding of a checkbox"],
    ["show", "show={$1}", "Shown while the expression is true"],
    ["style:", "style:$1={$2}", "One style property"],
    ["transition:", "transition:${1|fade,slide,scale,fly,blur|}", "Animates entering and leaving"],
    ["in:", "in:${1|fade,slide,scale,fly,blur|}", "Animates entering only"],
    ["out:", "out:${1|fade,slide,scale,fly,blur|}", "Animates leaving only"],
    ["transition:css", 'transition:css="$1"', "Enter and leave classes with this prefix"],
    ["transition:use", "transition:use={$1}", "A transition made with defineTransition"],
    ["animate:flip", "animate:flip", "Moves keyed @for items smoothly"],
  ];
  for (const [label, newText, detail] of whippet) {
    items.push({
      label,
      detail,
      kind: CompletionItemKind.Property,
      sortText: `2${label}`,
      insertTextFormat: InsertTextFormat.Snippet,
      textEdit: { range: replace, newText },
    });
  }
  return items;
}

/**
 * Completion items at `offset` in a `.whip` document.
 *
 * @example
 * ```ts
 * const items = complete(state, document, path, document.offsetAt(params.position));
 * ```
 */
export function complete(state: WhipState, document: TextDocument, path: string, offset: number): CompletionItem[] {
  const { tree, source, shadow } = state.file;
  const context = completionContext(tree, source, shadow.mappings, offset);
  switch (context.kind) {
    case "directive": {
      const replace = range(document, context.start, offset);
      return DIRECTIVES.filter((directive) => context.topLevel || directive.section !== true).map(
        (directive, index) => ({
          label: directive.name,
          detail: directive.detail,
          kind: CompletionItemKind.Keyword,
          sortText: String(index).padStart(2, "0"),
          insertTextFormat: InsertTextFormat.Snippet,
          textEdit: { range: replace, newText: directive.snippet },
        }),
      );
    }
    case "section":
      return SECTION_KEYWORDS[context.section].map((keyword) => ({
        label: keyword,
        kind: CompletionItemKind.Keyword,
        textEdit: { range: range(document, context.start, offset), newText: keyword },
      }));
    case "element": {
      const replace = range(document, context.start, offset);
      const components = componentsInScope(tree, source).map((name) => ({
        label: name,
        kind: CompletionItemKind.Class,
        detail: "component",
        sortText: `0${name}`,
        textEdit: { range: replace, newText: name },
      }));
      const elements = ELEMENTS.map((name, index) => ({
        label: name,
        kind: CompletionItemKind.Property,
        sortText: `1${String(index).padStart(3, "0")}`,
        textEdit: { range: replace, newText: name },
      }));
      return [...components, ...elements];
    }
    case "attribute": {
      const replace = range(document, context.start, offset);
      return /^[A-Z]/.test(context.tag)
        ? propItems(state, path, context.headStart, replace, offset)
        : attributeItems(context.tag, replace);
    }
    case "code": {
      const at = mapSourceOffset(shadow.mappings, offset);
      if (at === null) return [];
      const word = /[\w$]*$/.exec(source.slice(0, offset))?.[0].length ?? 0;
      return tsItems(state, path, at.offset, range(document, offset - word, offset), false);
    }
    case "none":
      return [];
  }
}

/**
 * Adds the type and documentation of a TypeScript completion item, which are too costly to compute for every
 * item of a list.
 *
 * @example
 * ```ts
 * connection.onCompletionResolve((item) => resolveCompletion(item, data, state));
 * ```
 */
export function resolveCompletion(item: CompletionItem, data: TsItemData, state: WhipState): CompletionItem {
  const details = state.service.getCompletionEntryDetails(
    state.shadowName,
    data.offset,
    data.name,
    {},
    data.source,
    {},
    data.data,
  );
  if (details === undefined) return item;
  const documentation = ts.displayPartsToString(details.documentation);
  return {
    ...item,
    detail: cleanTypeText(ts.displayPartsToString(details.displayParts)),
    ...(documentation === "" ? {} : { documentation: { kind: "markdown", value: documentation } }),
  };
}
