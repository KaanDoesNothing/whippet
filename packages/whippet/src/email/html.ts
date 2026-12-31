/**
 * A small HTML tree for email post-processing (decision 0541): parse, walk and write back. It only has to read
 * what Whippet itself renders, which is well formed, but it never throws on other input: unknown or broken markup
 * stays text. Attribute values and text are kept exactly as written (still escaped), so writing the tree back
 * changes nothing the inliner did not touch.
 */

/**
 * An element of the tree.
 *
 * @example
 * ```ts
 * const p: HtmlElement = { kind: "element", tag: "p", attributes: [["class", "lead"]], children: [] };
 * ```
 */
export interface HtmlElement {
  readonly kind: "element";
  /** Lower-case tag name. */
  readonly tag: string;
  /** Name (lower case) and raw value, `null` for an attribute without one, in source order. */
  attributes: [string, string | null][];
  readonly children: HtmlNode[];
}

/**
 * A node of the tree: an element, raw text (escaped as in the source), a comment, or a doctype.
 *
 * @example
 * ```ts
 * const text: HtmlNode = { kind: "text", text: "Hello &amp; welcome" };
 * ```
 */
export type HtmlNode =
  | HtmlElement
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "comment"; readonly text: string }
  | { readonly kind: "doctype"; readonly text: string };

/** Elements without an end tag. */
export const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/y;

/**
 * Parses HTML into a list of top-level nodes.
 *
 * @example
 * ```ts
 * parseHtml('<p class="a">Hi</p>')[0]; // { kind: "element", tag: "p", ... }
 * ```
 */
export function parseHtml(html: string): HtmlNode[] {
  const top: HtmlNode[] = [];
  const stack: HtmlElement[] = [];
  const children = (): HtmlNode[] => stack.at(-1)?.children ?? top;
  let at = 0;
  const text = (end: number): void => {
    if (end > at) children().push({ kind: "text", text: html.slice(at, end) });
  };
  while (at < html.length) {
    const lt = html.indexOf("<", at);
    if (lt === -1) break;
    if (html.startsWith("<!--", lt)) {
      text(lt);
      const end = html.indexOf("-->", lt + 4);
      const stop = end === -1 ? html.length : end;
      children().push({ kind: "comment", text: html.slice(lt + 4, stop) });
      at = end === -1 ? html.length : end + 3;
      continue;
    }
    if (/^<!doctype/i.test(html.slice(lt, lt + 9))) {
      text(lt);
      const end = html.indexOf(">", lt);
      children().push({ kind: "doctype", text: html.slice(lt + 2, end === -1 ? html.length : end) });
      at = end === -1 ? html.length : end + 1;
      continue;
    }
    const close = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/.exec(html.slice(lt, lt + 80));
    if (close !== null) {
      text(lt);
      const tag = (close[1] ?? "").toLowerCase();
      const open = stack.map((element) => element.tag).lastIndexOf(tag);
      // A stray end tag is dropped; one that closes an outer element closes the inner ones too.
      if (open !== -1) stack.length = open;
      at = lt + close[0].length;
      continue;
    }
    const name = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt, lt + 40));
    if (name === null) {
      // A lone `<` is text.
      text(lt + 1);
      at = lt + 1;
      continue;
    }
    text(lt);
    const element: HtmlElement = { kind: "element", tag: (name[1] ?? "").toLowerCase(), attributes: [], children: [] };
    let cursor = lt + name[0].length;
    for (;;) {
      while (cursor < html.length && /[\s/]/.test(html[cursor] ?? "")) cursor += 1;
      if (cursor >= html.length || html[cursor] === ">") break;
      ATTRIBUTE.lastIndex = cursor;
      const match = ATTRIBUTE.exec(html);
      if (match === null) {
        cursor += 1;
        continue;
      }
      const value = match[2] ?? match[3] ?? match[4] ?? null;
      element.attributes.push([(match[1] ?? "").toLowerCase(), value]);
      cursor = ATTRIBUTE.lastIndex;
    }
    at = Math.min(html.length, cursor + 1);
    children().push(element);
    if (VOID_ELEMENTS.has(element.tag)) continue;
    if (RAW_TEXT.has(element.tag)) {
      const end = html.toLowerCase().indexOf(`</${element.tag}`, at);
      const stop = end === -1 ? html.length : end;
      if (stop > at) element.children.push({ kind: "text", text: html.slice(at, stop) });
      const gt = end === -1 ? -1 : html.indexOf(">", end);
      at = gt === -1 ? html.length : gt + 1;
      continue;
    }
    stack.push(element);
  }
  text(html.length);
  return top;
}

/**
 * Writes nodes back as HTML.
 *
 * @example
 * ```ts
 * writeHtml(parseHtml("<p>Hi</p>")); // "<p>Hi</p>"
 * ```
 */
export function writeHtml(nodes: readonly HtmlNode[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.kind === "text") out += node.text;
    else if (node.kind === "comment") out += `<!--${node.text}-->`;
    else if (node.kind === "doctype") out += `<!${node.text}>`;
    else {
      const attributes = node.attributes
        .map(([name, value]) => (value === null ? ` ${name}` : ` ${name}="${value.replace(/"/g, "&quot;")}"`))
        .join("");
      out += `<${node.tag}${attributes}>`;
      if (!VOID_ELEMENTS.has(node.tag)) out += `${writeHtml(node.children)}</${node.tag}>`;
    }
  }
  return out;
}

/**
 * The value of an attribute, or `undefined` when the element has none (`null` for one without a value).
 *
 * @example
 * ```ts
 * attribute(element, "href"); // "https://example.com"
 * ```
 */
export function attribute(element: HtmlElement, name: string): string | null | undefined {
  return element.attributes.find(([key]) => key === name)?.[1];
}

/**
 * Sets an attribute, replacing the first one of that name or adding it at the end.
 *
 * @example
 * ```ts
 * setAttribute(table, "role", "presentation");
 * ```
 */
export function setAttribute(element: HtmlElement, name: string, value: string): void {
  const index = element.attributes.findIndex(([key]) => key === name);
  if (index === -1) element.attributes.push([name, value]);
  else element.attributes[index] = [name, value];
}

/**
 * Every element under `nodes`, depth first, each with its ancestors (outermost first).
 *
 * @example
 * ```ts
 * for (const { element } of elements(tree)) console.log(element.tag);
 * ```
 */
export function* elements(
  nodes: readonly HtmlNode[],
  ancestors: readonly HtmlElement[] = [],
): Generator<{ readonly element: HtmlElement; readonly ancestors: readonly HtmlElement[] }> {
  for (const node of nodes) {
    if (node.kind !== "element") continue;
    yield { element: node, ancestors };
    yield* elements(node.children, [...ancestors, node]);
  }
}
