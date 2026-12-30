/**
 * Component styles at runtime (decisions 0151 and 0152). A compiled component carries its own CSS and the
 * components and stylesheets it imports; a page's styles are everything reachable from the page and its
 * layouts, in a fixed order, each once. Nothing here runs in the browser: the result goes into the page head.
 */

/**
 * What a compiled component or an imported stylesheet carries: its own CSS, already scoped, and the modules it
 * imports that may carry styles too.
 *
 * @example
 * ```ts
 * const styles: StyleNode = { css: ".card[data-w-1a2b3c4] { padding: 1rem }", uses: () => [Button] };
 * ```
 */
export interface StyleNode {
  readonly css: string | null;
  /** Default exports of imported `.whip`, `.md` and stylesheet files; a function because imports may be cyclic. */
  readonly uses: () => readonly unknown[];
}

/** One stylesheet of a page: the id of the component or file it came from, and its CSS. */
export interface CollectedStyle {
  readonly id: string;
  readonly css: string;
}

const SHEET: unique symbol = Symbol.for("whippet.stylesheet");

/**
 * An imported stylesheet file, the default export of `import "./app.scss"` in a `.whip` file.
 *
 * @example
 * ```ts
 * import theme from "./theme.css"; // in a .whip file, through the loader
 * theme.id; // "app/theme.css"
 * ```
 */
export interface Stylesheet {
  readonly [SHEET]: true;
  /** Project-relative path of the file. */
  readonly id: string;
  readonly styles: StyleNode;
}

const NO_USES = (): readonly unknown[] => [];

/**
 * Creates the module value of an imported stylesheet; the loader generates the call.
 *
 * @example
 * ```ts
 * export default stylesheet("app/theme.css", ":root { --accent: teal }");
 * ```
 */
export function stylesheet(id: string, css: string): Stylesheet {
  return Object.freeze({ [SHEET]: true as const, id, styles: Object.freeze({ css, uses: NO_USES }) });
}

/** The id and styles of a component or stylesheet, or `null` for any other value. */
function styleNodeOf(value: unknown): { id: string; styles: StyleNode } | null {
  if (typeof value !== "object" || value === null) return null;
  const id: unknown = Reflect.get(value, "id");
  const styles: unknown = Reflect.get(value, "styles");
  if (typeof id !== "string" || typeof styles !== "object" || styles === null) return null;
  const css: unknown = Reflect.get(styles, "css");
  const uses: unknown = Reflect.get(styles, "uses");
  if ((css !== null && typeof css !== "string") || typeof uses !== "function") return null;
  // Both fields were checked above; `uses` is the generated thunk.
  return { id, styles: styles as StyleNode };
}

/**
 * Orders a style graph: depth first from each root, a node's imports before the node itself, every node once.
 * So a layout's imported reset comes before the components it renders, and a page's own rules come after
 * everything it imports and can override it. The build (over files) and the runtime (over modules) share it.
 *
 * @example
 * ```ts
 * orderStyles([page], (n) => n.id, (n) => n.css, (n) => n.uses); // [{ id: "Card", css }, { id: "Page", css }]
 * ```
 */
export function orderStyles<Node>(
  roots: readonly Node[],
  key: (node: Node) => string,
  css: (node: Node) => string | null,
  uses: (node: Node) => readonly Node[],
): CollectedStyle[] {
  const seen = new Set<string>();
  const out: CollectedStyle[] = [];
  const visit = (node: Node): void => {
    const id = key(node);
    if (seen.has(id)) return;
    seen.add(id);
    for (const used of uses(node)) visit(used);
    const text = css(node);
    if (text !== null && text !== "") out.push({ id, css: text });
  };
  for (const root of roots) visit(root);
  return out;
}

/**
 * The styles of every component and stylesheet reachable from `roots` (a page's layouts, outermost first, then
 * the page), in the order of {@link orderStyles}.
 *
 * @example
 * ```ts
 * collectStyles([Layout, Page]).map((style) => style.css).join("\n");
 * ```
 */
export function collectStyles(roots: readonly unknown[]): CollectedStyle[] {
  const nodes = roots.map(styleNodeOf).filter((node) => node !== null);
  return orderStyles(
    nodes,
    (node) => node.id,
    (node) => node.styles.css,
    (node) =>
      node.styles
        .uses()
        .map(styleNodeOf)
        .filter((used) => used !== null),
  );
}

/**
 * CSS as the content of a `<style>` element: `</style` inside it would end the element early, and `\/` means `/`
 * to CSS, so it is escaped.
 *
 * @example
 * ```ts
 * styleElement("a::after { content: '</style>' }"); // "<style>a::after { content: '<\/style>' }</style>"
 * ```
 */
export function styleElement(css: string): string {
  return css === "" ? "" : `<style>${css.replace(/<\/(style)/gi, "<\\/$1")}</style>`;
}
