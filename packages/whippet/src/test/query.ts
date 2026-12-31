/**
 * A tiny query API over rendered HTML for tests (decision 0442): find elements by CSS selector and read their
 * tag, attributes and text. It uses Bun's `HTMLRewriter`, so selectors are the ones it supports (tags, classes,
 * ids, attributes, descendants and children) and no DOM is built.
 */
import { decodeForCheck } from "../server/entities";

/**
 * An element found by {@link queryHtml}.
 *
 * @example
 * ```ts
 * const button: FoundElement = { tag: "button", attributes: { type: "submit" }, text: "Save" };
 * ```
 */
export interface FoundElement {
  /** Lower-case tag name. */
  readonly tag: string;
  /** Attribute values with character references decoded. */
  readonly attributes: Readonly<Record<string, string>>;
  /** Its text and its descendants' text, references decoded and white space collapsed. */
  readonly text: string;
}

/**
 * Rendered HTML with the query API.
 *
 * @example
 * ```ts
 * const page = queryHtml('<ul><li>One</li><li class="on">Two</li></ul>');
 * page.find("li").length; // 2
 * page.get("li.on").text; // "Two"
 * ```
 */
export interface QueryableHtml {
  readonly html: string;
  /** Every element matching `selector`, in document order. */
  readonly find: (selector: string) => FoundElement[];
  /** The first element matching `selector`; throws with the HTML when there is none. */
  readonly get: (selector: string) => FoundElement;
  /** Whether any element matches `selector`. */
  readonly has: (selector: string) => boolean;
  /** The text of the first match of `selector`, or of the whole HTML without a selector. */
  readonly text: (selector?: string) => string;
  /** An attribute of the first match of `selector`, or `null`. */
  readonly attr: (selector: string, name: string) => string | null;
}

const collapse = (text: string): string => decodeForCheck(text).replace(/\s+/g, " ").trim();

// Block boundaries become spaces, so "<p>a</p><p>b</p>" reads "a b"; inline tags vanish, so "<b>A</b>!" reads "A!".
const BLOCK =
  /<\/?(?:address|article|aside|blockquote|br|dd|div|dl|dt|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|td|th|tr|ul)\b[^>]*>/gi;

/** The text of an HTML string: scripts and styles dropped, tags removed. */
const plainText = (html: string): string =>
  collapse(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(BLOCK, " ")
      .replace(/<[^>]*>/g, ""),
  );

interface Open {
  readonly tag: string;
  readonly attributes: Record<string, string>;
  text: string;
}

function findAll(html: string, selector: string): FoundElement[] {
  const found: FoundElement[] = [];
  const open: Open[] = [];
  const finish = (item: Open): void => {
    const index = open.indexOf(item);
    if (index !== -1) open.splice(index, 1);
  };
  new HTMLRewriter()
    .on(selector, {
      element(element) {
        const attributes: Record<string, string> = {};
        for (const [name, value] of element.attributes) attributes[name] = decodeForCheck(value);
        const item: Open = { tag: element.tagName.toLowerCase(), attributes, text: "" };
        // Kept in document order: an element is listed when it starts, its text fills in until it ends.
        found.push(item);
        if (element.selfClosing || !element.canHaveContent) return;
        open.push(item);
        element.onEndTag(() => {
          finish(item);
        });
      },
      text(chunk) {
        for (const item of open) item.text += chunk.text;
      },
    })
    .transform(html);
  return found.map((item) => ({ tag: item.tag, attributes: item.attributes, text: collapse(item.text) }));
}

/**
 * Wraps HTML in the query API.
 *
 * @example
 * ```ts
 * const html = queryHtml("<p>Hello, <b>Ada</b>!</p>");
 * html.text("p"); // "Hello, Ada!"
 * html.attr("p", "class"); // null
 * ```
 */
export function queryHtml(html: string): QueryableHtml {
  const get = (selector: string): FoundElement => {
    const first = findAll(html, selector)[0];
    if (first === undefined) throw new Error(`No element matches ${JSON.stringify(selector)} in:\n${html}`);
    return first;
  };
  return {
    html,
    find: (selector) => findAll(html, selector),
    get,
    has: (selector) => findAll(html, selector).length > 0,
    text: (selector) => (selector === undefined ? plainText(html) : get(selector).text),
    attr: (selector, name) => findAll(html, selector)[0]?.attributes[name] ?? null,
  };
}
