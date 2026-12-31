/**
 * Checks a parsed file for problems the parser cannot see: dynamic values where they would run as code (WHIP4001),
 * duplicate attributes (WHIP3001), content in void elements (WHIP3004), `@route` outside `pages/` (WHIP3005),
 * `{expr}` inside `@style` (WHIP4002), names `@route` declares twice, and invalid style properties or local
 * component parameters. The rules of live components and of where code runs (`@server`, `@client`, `on:`, `bind:`,
 * `show`, `pending()`, keys) are in `live/` and `client/` (decisions 0171 and 0261).
 *
 * Code generation runs only when this reports no errors, so it can trust the tree.
 */
import type { Attribute, AttributeNode, Code, File, MarkupNode, StyleSection, Template } from "./ast";
import { RAW_TEXT_ELEMENTS, STYLE_PROPERTY, VOID_ELEMENTS, isExecutableAttribute, tagName } from "./codegen/html";
import { codeSpan } from "./codegen/positions";
import { splitParams } from "./codegen/scan";
import type { Diagnostic, DiagnosticCode, Span } from "./diagnostics";
import { checkClient } from "./client/check";
import { checkMarkup } from "./live/check-markup";
import { checkServer, type LiveCheck } from "./live/check-server";
import { fileNames, type FileNames } from "./live/names";
import type { ClientPlan } from "./client/plan";
import { findInterpolations } from "./style/interpolation";
import { propLocal } from "./props";

interface Analysis {
  readonly source: string;
  readonly diagnostics: Diagnostic[];
  /** The file is a live component: its template renders again after every action, where nothing streams. */
  readonly live?: boolean;
}

function report(a: Analysis, code: DiagnosticCode, message: string, span: Span, suggestion?: string): void {
  a.diagnostics.push(
    suggestion === undefined
      ? { code, severity: "error", message, span }
      : { code, severity: "error", message, span, suggestion },
  );
}

function isDynamic(value: Template | Code | null): boolean {
  if (value === null) return false;
  return value.kind === "Code" || value.parts.some((part) => typeof part !== "string");
}

/** Every piece of embedded code in a template or code value. */
function codesOf(value: Template | Code | null): Code[] {
  if (value === null) return [];
  if (value.kind === "Code") return [value];
  return value.parts.filter((part): part is Code => typeof part !== "string");
}

function attributeKey(attribute: AttributeNode): string | null {
  switch (attribute.kind) {
    case "Attribute":
      return attribute.name === "class" || attribute.name === "style" ? null : attribute.name.toLowerCase();
    case "ClassToggle":
      return `.${attribute.className}`;
    case "StyleProperty":
      return `style:${attribute.property.toLowerCase()}`;
    default:
      return null;
  }
}

function checkAttributes(
  a: Analysis,
  attributes: readonly AttributeNode[],
  owner: { readonly element: string | null; readonly id: string | null },
): void {
  const seen = new Set<string>(owner.id === null ? [] : ["id"]);
  // `class=` and `style=` merge with shorthand and toggles, but writing either twice is still a mistake.
  const seenWhole = new Set<string>();
  for (const attribute of attributes) {
    const key = attributeKey(attribute);
    const whole = attribute.kind === "Attribute" && key === null ? attribute.name : null;
    if ((key !== null && seen.has(key)) || (whole !== null && seenWhole.has(whole))) {
      report(a, "WHIP3001", "This attribute is already set on this element.", attribute.span, "Remove one of them.");
    }
    if (key !== null) seen.add(key);
    if (whole !== null) seenWhole.add(whole);
    checkAttribute(a, attribute, owner.element);
  }
}

const CLASS_COLON = /^class:([\w-]+)$/i;

/**
 * `class:name={...}` is how other template languages toggle a class. In Whippet it is a plain attribute named
 * `class:name`, so the class never changes; the toggle is `.name={...}` (decision 0591). A warning, because the
 * attribute is valid HTML and could be meant.
 */
function checkClassColon(a: Analysis, attribute: Attribute): void {
  const name = CLASS_COLON.exec(attribute.name)?.[1];
  if (name === undefined) return;
  a.diagnostics.push({
    code: "WHIP3031",
    severity: "warning",
    message: `${attribute.name} is not a conditional class: it renders an attribute named "${attribute.name}".`,
    span: attribute.span,
    suggestion: `Write .${name}={...} to add the class "${name}" while the value is true.`,
  });
}

function checkAttribute(a: Analysis, attribute: AttributeNode, element: string | null): void {
  switch (attribute.kind) {
    case "Attribute": {
      checkClassColon(a, attribute);
      if (element === null) return;
      if (isExecutableAttribute(attribute.name) && isDynamic(attribute.value)) {
        report(
          a,
          "WHIP4001",
          `The ${attribute.name} attribute cannot have a dynamic value, because the browser would run it as code.`,
          attribute.span,
          attribute.name.toLowerCase().startsWith("on")
            ? `Use on:${attribute.name.slice(2)}={...} to call an action of a live component.`
            : "Write the value as literal text.",
        );
      }
      return;
    }
    case "Spread":
      return;
    case "ClassToggle":
    case "StyleProperty":
      if (element === null) {
        report(
          a,
          "WHIP2004",
          `${attribute.kind === "ClassToggle" ? "Conditional classes" : "style: properties"} apply only to elements.`,
          attribute.span,
          "Pass a prop and use it on an element inside the component.",
        );
      } else if (attribute.kind === "StyleProperty" && !STYLE_PROPERTY.test(attribute.property)) {
        report(a, "WHIP2004", `"${attribute.property}" is not a valid CSS property name.`, attribute.span);
      }
      return;
    case "EventHandler":
    case "Binding":
      // Where handlers and bindings may appear, and what they may do, is checked in `live/check-markup.ts`.
      return;
  }
}

/** Reports `{expr}` in a `@style` section: styles never interpolate (decision 0005). */
function checkStyle(a: Analysis, style: StyleSection): void {
  for (const found of findInterpolations(style.source.code)) {
    report(
      a,
      "WHIP4002",
      "Styles cannot contain `{expr}` interpolation.",
      codeSpan(a.source, style.source, found.start, found.end - found.start),
      "Set dynamic values with `style:prop={value}` on the element, or through a CSS custom property.",
    );
  }
}

/** Reports dynamic content inside `script` or `style`, which would run as code. */
function checkRawText(a: Analysis, node: MarkupNode, element: string): void {
  const dynamic = (span: Span): void => {
    report(
      a,
      "WHIP4001",
      `<${element}> content cannot contain dynamic values, because the browser would run them as code.`,
      span,
      "Pass data in a data-* attribute, or move the code to a file.",
    );
  };
  switch (node.kind) {
    case "Text":
      codesOf(node.content).forEach((code) => {
        dynamic(code.span);
      });
      return;
    case "RawHtml":
    case "Markdown":
    case "ComponentCall":
    case "Children":
    case "Render":
      dynamic(node.span);
      return;
    default:
      return;
  }
}

function checkNodes(a: Analysis, nodes: readonly MarkupNode[], rawText: string | null): void {
  for (const node of nodes) {
    if (rawText !== null) checkRawText(a, node, rawText);
    checkNode(a, node, rawText);
  }
}

function checkNode(a: Analysis, node: MarkupNode, rawText: string | null): void {
  switch (node.kind) {
    case "Element": {
      const name = tagName(node.name).toLowerCase();
      checkAttributes(a, node.attributes, { element: name, id: node.id });
      if (VOID_ELEMENTS.has(name) && node.children.length > 0) {
        report(
          a,
          "WHIP3004",
          `<${name}> is a void element and cannot have content.`,
          node.children[0]?.span ?? node.span,
          "Remove the content or use a different element.",
        );
      }
      checkNodes(a, node.children, RAW_TEXT_ELEMENTS.has(name) ? name : rawText);
      return;
    }
    case "ComponentCall":
      checkAttributes(a, node.attributes, { element: null, id: null });
      checkNodes(a, node.children, rawText);
      for (const slot of node.slots) checkNodes(a, slot.children, rawText);
      return;
    case "If":
      for (const branch of node.branches) checkNodes(a, branch.children, rawText);
      return;
    case "For":
      checkNodes(a, node.children, rawText);
      if (node.empty !== null) checkNodes(a, node.empty, rawText);
      return;
    case "Await":
      if (a.live === true) {
        report(
          a,
          "WHIP3032",
          "`@await` cannot be used in a live component: its template renders again after every action, all at once.",
          { start: node.span.start, end: node.value.span.end },
          "Load the value in `@server` with `load`, or put the `@await` in the page around the live component.",
        );
      }
      checkNodes(a, node.children, rawText);
      if (node.pending !== null) checkNodes(a, node.pending, rawText);
      if (node.catch !== null) checkNodes(a, node.catch.children, rawText);
      return;
    case "Match":
      for (const matchCase of node.cases) checkNodes(a, matchCase.children, rawText);
      if (node.defaultCase !== null) checkNodes(a, node.defaultCase, rawText);
      return;
    case "LocalComponent": {
      const result = splitParams(node.params.code);
      if ("error" in result) {
        report(
          a,
          "WHIP2008",
          "Each parameter of @component needs a plain name, as in `label: string` or `href?: string`.",
          codeSpan(a.source, node.params, result.error, 1),
        );
      }
      checkNodes(a, node.children, null);
      return;
    }
    default:
      return;
  }
}

/**
 * Whether a file lies in a `pages/` directory, where `@route` is allowed (decision 0004). Accepts project-relative
 * and absolute paths with either separator.
 *
 * @example
 * ```ts
 * isPageFile("app/pages/users/[id].whip"); // true
 * isPageFile("app/components/Card.whip"); // false
 * ```
 */
export function isPageFile(filename: string): boolean {
  return /(?:^|[\\/])pages[\\/]/.test(filename);
}

/** `@route` only in pages, and every name it brings into scope declared once (props included). */
function checkRoute(a: Analysis, file: File, filename: string): void {
  const route = file.route;
  if (route === null) return;
  if (!isPageFile(filename)) {
    report(
      a,
      "WHIP3005",
      "`@route` is only allowed in pages: files inside a `pages/` directory.",
      route.span,
      "Move the file into `pages/`, or remove `@route` and pass the data as props.",
    );
  }
  // The built-ins of `@route` are parameters of its compiled `load`, so a load cannot take their names either.
  const builtIns = ["params", "query", "ctx", "t", "redirect", "notFound", "defer"];
  const taken = new Set([...builtIns, ...(file.props?.props ?? []).map((prop) => propLocal(prop.name))]);
  for (const load of route.loads) {
    if (taken.has(load.name)) {
      report(
        a,
        "WHIP2008",
        `\`${load.name}\` is already declared${builtIns.includes(load.name) ? " by `@route`" : ""}.`,
        load.span,
        "Give the load another name.",
      );
    }
    taken.add(load.name);
  }
}

const DEFAULT_IMPORT = /^import\s+([A-Za-z_$][\w$]*)\s*(?:,|from\b)/;

/**
 * The `children:` line (decision 0690): each part is a component imported from a `.whip` file, and a live
 * component has none, because an action re-renders it without its caller's content.
 */
function checkParts(a: Analysis, file: File): void {
  const parts = file.props?.parts;
  if (parts === undefined) return;
  if (file.server !== null) {
    report(
      a,
      "WHIP3033",
      "A live component cannot have a `children:` line: an action re-renders it without its caller's content.",
      parts.span,
      "Pass the parts' data as a prop, or put the parts in a component without `@server`.",
    );
    return;
  }
  const components = new Set(
    file.imports.flatMap((node) => {
      const name =
        node.typeOnly || !node.source.endsWith(".whip")
          ? undefined
          : DEFAULT_IMPORT.exec(node.statement.code.trim())?.[1];
      return name === undefined ? [] : [name];
    }),
  );
  for (const part of parts.components) {
    if (components.has(part.name)) continue;
    report(
      a,
      "WHIP3033",
      `\`${part.name}\` is not a component imported from a .whip file, so it cannot be a part.`,
      part.span,
      `Import it: \`@import ${part.name} from "./${part.name}.whip"\`.`,
    );
  }
}

/**
 * Analyzes a parsed file and returns its diagnostics in source order. `filename` decides whether `@route` is
 * allowed (only under `pages/`).
 *
 * @example
 * ```ts
 * const { file } = parse(source, "Login.whip");
 * const problems = analyze(file, source, "views/Login.whip");
 * ```
 */
export function analyze(file: File, source: string, filename = ""): Diagnostic[] {
  return analyzeFile(file, source, filename).diagnostics;
}

/**
 * {@link analyze}, also returning the plan of the file's browser code, so `compile` walks the markup once
 * (decision 0261).
 *
 * @example
 * ```ts
 * const { diagnostics, plan } = analyzeFile(file, source, "views/Users.whip");
 * ```
 */
export function analyzeFile(
  file: File,
  source: string,
  filename = "",
): { diagnostics: Diagnostic[]; plan: ClientPlan; names: FileNames } {
  const a: Analysis = { source, diagnostics: [], live: file.server !== null };
  checkRoute(a, file, filename);
  checkParts(a, file);
  if (file.style !== null) checkStyle(a, file.style);
  const names = fileNames(file);
  const live: LiveCheck = { source, names, diagnostics: a.diagnostics };
  checkServer(live, file);
  checkClient(live, file);
  const plan = checkMarkup(live, file);
  checkNodes(a, file.body, null);
  return { diagnostics: a.diagnostics.sort((x, y) => x.span.start.offset - y.span.start.offset), plan, names };
}
