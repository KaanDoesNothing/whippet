/**
 * Turns the main content of a rendered page into Markdown, for the `.md` copy of each page and `llms.txt`.
 *
 * It only needs to understand the HTML this site writes: headings, paragraphs, lists, links, inline code,
 * emphasis, tables, callouts and highlighted code blocks. Anything else contributes its text.
 */

interface Node {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: (Node | string)[];
}

const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "wbr"]);

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    const known = ENTITIES[name.toLowerCase()];
    if (known !== undefined) return known;
    if (name.startsWith("#x")) return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith("#")) return String.fromCodePoint(parseInt(name.slice(1), 10));
    return whole;
  });
}

/** A forgiving HTML tree builder; the input is this site's own output. */
function parse(html: string): Node {
  const root: Node = { tag: "root", attrs: {}, children: [] };
  const stack: Node[] = [root];
  const token =
    /<!--[\s\S]*?-->|<\/([a-z0-9]+)\s*>|<([a-z0-9]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|[^<]+|</gi;
  for (const match of html.matchAll(token)) {
    const [text, closing, opening, attrText] = match;
    const parent = stack.at(-1) ?? root;
    if (text.startsWith("<!--")) continue;
    if (closing !== undefined) {
      const index = stack.findLastIndex((node) => node.tag === closing.toLowerCase());
      if (index > 0) stack.length = index;
    } else if (opening !== undefined) {
      const attrs: Record<string, string> = {};
      for (const attr of (attrText ?? "").matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) {
        const name = attr[1];
        if (name) attrs[name.toLowerCase()] = decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? "");
      }
      const node: Node = { tag: opening.toLowerCase(), attrs, children: [] };
      parent.children.push(node);
      if (!VOID.has(node.tag) && !text.endsWith("/>")) stack.push(node);
    } else {
      parent.children.push(decodeEntities(text));
    }
  }
  return root;
}

const textOf = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));

function inline(node: Node | string): string {
  if (typeof node === "string") return node.replace(/\s+/g, " ");
  const content = node.children.map(inline).join("");
  switch (node.tag) {
    case "code":
      return `\`${textOf(node)}\``;
    case "strong":
    case "b":
      return `**${content}**`;
    case "em":
    case "i":
      return `_${content}_`;
    case "a":
      return node.attrs.href ? `[${content}](${node.attrs.href})` : content;
    case "br":
      return "\n";
    default:
      return content;
  }
}

const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "ul", "ol", "table", "div", "pre", "aside", "section", "dl"]);

function blocks(node: Node): string[] {
  const out: string[] = [];
  let pending = "";
  const flush = () => {
    if (pending.trim()) out.push(pending.trim());
    pending = "";
  };
  for (const child of node.children) {
    if (typeof child === "string" || !BLOCK_TAGS.has(child.tag)) {
      pending += inline(child);
      continue;
    }
    flush();
    out.push(...block(child));
  }
  flush();
  return out;
}

function block(node: Node): string[] {
  const text = () => node.children.map(inline).join("").trim();
  switch (node.tag) {
    case "h1":
    case "h2":
    case "h3":
    case "h4":
      return [`${"#".repeat(Number(node.tag[1]))} ${text()}`];
    case "p":
      return [text()];
    case "ul":
    case "ol":
      return [
        node.children
          .filter((child): child is Node => typeof child !== "string" && child.tag === "li")
          .map((li, i) => `${node.tag === "ol" ? `${i + 1}.` : "-"} ${blocks(li).join(" ")}`)
          .join("\n"),
      ];
    case "pre":
      return [`\`\`\`\n${textOf(node).replace(/\n$/, "")}\n\`\`\``];
    case "table":
      return [table(node)];
    case "aside":
      return [
        blocks(node)
          .map((paragraph) => `> ${paragraph}`)
          .join("\n>\n"),
      ];
    case "div":
      if (node.attrs.class?.split(" ").includes("code")) {
        return [`\`\`\`${node.attrs["data-lang"] ?? ""}\n${textOf(node).replace(/\n$/, "")}\n\`\`\``];
      }
      return blocks(node);
    default:
      return blocks(node);
  }
}

function table(node: Node): string {
  const rows: string[][] = [];
  const visit = (n: Node) => {
    for (const child of n.children) {
      if (typeof child === "string") continue;
      if (child.tag === "tr") {
        rows.push(
          child.children
            .filter((cell): cell is Node => typeof cell !== "string" && (cell.tag === "td" || cell.tag === "th"))
            .map((cell) => cell.children.map(inline).join("").trim().replaceAll("|", "\\|")),
        );
      } else visit(child);
    }
  };
  visit(node);
  const [head, ...body] = rows;
  if (!head) return "";
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...body.map(line)].join("\n");
}

/** Finds `<main>` in a rendered page; the layout puts all page content there. */
function main(html: string): Node {
  const root = parse(html);
  const find = (node: Node): Node | null => {
    if (node.tag === "main") return node;
    for (const child of node.children) {
      if (typeof child === "string") continue;
      const found = find(child);
      if (found) return found;
    }
    return null;
  };
  const found = find(root);
  if (!found) throw new Error("The rendered page has no <main> element");
  return found;
}

/** Markdown for the main content of a rendered page. */
export function pageMarkdown(html: string): string {
  return `${blocks(main(html)).join("\n\n")}\n`;
}

const SPACED = new Set([...BLOCK_TAGS, "li", "tr", "td", "th", "br"]);

/** Like `textOf`, but block boundaries become spaces, so words from separate paragraphs do not run together. */
const spacedText = (node: Node | string): string =>
  typeof node === "string"
    ? node
    : SPACED.has(node.tag)
      ? ` ${node.children.map(spacedText).join("")} `
      : node.children.map(spacedText).join("");

/** Plain text of the main content, with whitespace collapsed, for the search index. */
export function pageText(html: string): string {
  return spacedText(main(html)).replace(/\s+/g, " ").trim();
}
