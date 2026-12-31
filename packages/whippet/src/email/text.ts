/**
 * The plain-text part of an email, made from its HTML (decision 0541). Mail clients that do not show HTML, and
 * spam filters, read it. Blocks become paragraphs, list items get a dash, links read `text (url)`, images their
 * `alt` text, table cells are separated by spaces and rows by line breaks. Hidden elements (the preheader, things
 * marked `aria-hidden` or `display: none`) are left out.
 */
import { decodeForCheck } from "../server/entities";
import { attribute, type HtmlElement, type HtmlNode } from "./html";

const BLOCKS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "center",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "ul",
]);

const SKIPPED = new Set(["head", "script", "style", "template", "title", "noscript"]);
const WIDTH = 78;

/** Paragraph break, line break, and text, before whitespace is tidied. */
const PARAGRAPH = "\u0000P";
const LINE = "\u0000L";

function decode(text: string): string {
  return decodeForCheck(text)
    .replace(/&nbsp;?/gi, " ")
    .replaceAll(String.fromCharCode(0xa0), " ");
}

function hidden(element: HtmlElement): boolean {
  if (attribute(element, "aria-hidden") === "true" || attribute(element, "hidden") !== undefined) return true;
  if (attribute(element, "data-preheader") !== undefined) return true;
  const style = (attribute(element, "style") ?? "").replace(/\s+/g, "").toLowerCase();
  return style.includes("display:none");
}

function textOf(nodes: readonly HtmlNode[], pre: boolean): string {
  let out = "";
  for (const node of nodes) {
    if (node.kind === "text")
      out += pre ? decode(node.text).replace(/\n/g, LINE) : decode(node.text).replace(/\s+/g, " ");
    else if (node.kind === "element") out += elementText(node, pre);
  }
  return out;
}

function elementText(element: HtmlElement, pre: boolean): string {
  if (SKIPPED.has(element.tag) || hidden(element)) return "";
  switch (element.tag) {
    case "br":
      return LINE;
    case "hr":
      return `${PARAGRAPH}${"-".repeat(24)}${PARAGRAPH}`;
    case "img": {
      const alt = attribute(element, "alt");
      return alt === undefined || alt === null || alt.trim() === "" ? "" : decode(alt);
    }
    case "a": {
      const inner = textOf(element.children, pre).trim();
      const href = decode(attribute(element, "href") ?? "").trim();
      if (href === "" || href.startsWith("#") || /^javascript:/i.test(href)) return inner;
      const shown = href.replace(/^mailto:/i, "");
      if (inner === "" || inner === shown || inner === href) return shown;
      return `${inner} (${shown})`;
    }
    case "li":
      return `${LINE}- ${textOf(element.children, pre).trim()}`;
    case "tr":
      return `${textOf(element.children, pre)}${LINE}`;
    case "td":
    case "th":
      return ` ${textOf(element.children, pre)} `;
    case "pre":
      return `${PARAGRAPH}${textOf(element.children, true)}${PARAGRAPH}`;
    default: {
      const inner = textOf(element.children, pre);
      return BLOCKS.has(element.tag) ? `${PARAGRAPH}${inner}${PARAGRAPH}` : inner;
    }
  }
}

function wrap(line: string): string {
  if (line.length <= WIDTH) return line;
  const words = line.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    // Long words (links) are never split; they would stop working.
    if (current !== "" && current.length + 1 + word.length > WIDTH) {
      lines.push(current);
      current = word;
    } else current = current === "" ? word : `${current} ${word}`;
  }
  if (current !== "") lines.push(current);
  return lines.join("\n");
}

/**
 * The plain-text version of an email's HTML.
 *
 * @example
 * ```ts
 * htmlToText(parseHtml('<p>Hi <a href="https://x.test/c">confirm</a></p>')); // "Hi confirm (https://x.test/c)"
 * ```
 */
export function htmlToText(nodes: readonly HtmlNode[]): string {
  const raw = textOf(nodes, false);
  const paragraphs = raw
    .split(PARAGRAPH)
    .map((paragraph) =>
      paragraph
        .split(LINE)
        .map((line) => line.replace(/[ \t]+/g, " ").trim())
        .filter((line, index, all) => line !== "" || (index > 0 && index < all.length - 1 && all[index - 1] !== ""))
        .map(wrap)
        .join("\n")
        .trim(),
    )
    .filter((paragraph) => paragraph !== "");
  return paragraphs.join("\n\n");
}
