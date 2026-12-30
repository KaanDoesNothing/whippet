/**
 * The generated API reference, ready for the pages: TSDoc as HTML and signatures and examples highlighted. The
 * TypeScript compiler and Shiki are imported from the sources at runtime rather than bundled into `dist/server.js`:
 * the pages only need them while they are prerendered (decision 0333).
 */
import type { ApiModule, ApiOption } from "./api-docs";
import { importFromDocs } from "./paths";
import type { TocEntry } from "./toc";

const { apiReference, optionsReference } = await importFromDocs<typeof import("./api-docs")>("lib/api-docs.ts");
const { sharedHighlight } = await importFromDocs<typeof import("./highlight")>("lib/highlight.ts");
const highlight = await sharedHighlight();

const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** One line of TSDoc as HTML: escaped, with `code`, **bold** and `{@link Name}` as their elements. */
function inlineHtml(text: string): string {
  return text
    .replace(/[&<>"]/g, (char) => ESCAPES[char] ?? char)
    .replace(/\{@link\s+([^}\s]+)\s*\}/g, "<code>$1</code>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

/**
 * TSDoc text as HTML paragraphs and lists, the way the sources write it: blank lines between paragraphs, `- ` items.
 *
 * @example
 * docHtml("Builds the `Context`.\n\n- one\n- two"); // "<p>Builds the <code>Context</code>.</p><ul>..."
 */
export function docHtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split("\n").map((line) => line.trim());
      if (lines.every((line) => line.startsWith("- "))) {
        return `<ul>${lines.map((line) => `<li>${inlineHtml(line.slice(2))}</li>`).join("")}</ul>`;
      }
      // A list item may continue on the next line; join such lines to the item before them.
      if (lines[0]?.startsWith("- ") === true) {
        const items = block.split(/\n\s*- /).map((item) => item.replace(/^\s*- /, "").replace(/\s*\n\s*/g, " "));
        return `<ul>${items.map((item) => `<li>${inlineHtml(item)}</li>`).join("")}</ul>`;
      }
      return `<p>${inlineHtml(lines.join(" "))}</p>`;
    })
    .join("");
}

/** A member of an entry point as its page shows it. */
export interface ApiMemberView {
  readonly name: string;
  readonly kind: string;
  readonly id: string;
  readonly docHtml: string;
  readonly signatureHtml: string;
  readonly examplesHtml: readonly string[];
  readonly source: string;
}

/** An entry point as its page shows it. */
export interface ApiModuleView {
  readonly specifier: string;
  readonly members: readonly ApiMemberView[];
  /** "On this page": one entry per member. */
  readonly toc: readonly TocEntry[];
}

/** An option as the options page shows it, with an id for its heading. */
export interface ApiOptionView {
  readonly path: string;
  readonly id: string;
  readonly depth: number;
  readonly optional: boolean;
  readonly typeHtml: string;
  readonly docHtml: string;
}

const view = (module: ApiModule): ApiModuleView => ({
  specifier: module.specifier,
  toc: module.members.map((member): TocEntry => ({ depth: 2, id: member.name.toLowerCase(), text: member.name })),
  members: module.members.map((member) => ({
    name: member.name,
    kind: member.kind,
    id: member.name.toLowerCase(),
    docHtml: docHtml(member.doc),
    signatureHtml: highlight(member.signature, "typescript"),
    examplesHtml: member.examples.map((example) => highlight(example, "typescript")),
    source: member.source,
  })),
});

/** Flattens the option tree into headings: `live`, then `live.expiry`, `live.maxBody` and so on. */
function flatten(options: readonly ApiOption[], prefix: string, depth: number): ApiOptionView[] {
  return options.flatMap((option) => {
    const path = prefix === "" ? option.name : `${prefix}.${option.name}`;
    return [
      {
        path,
        id: path.toLowerCase().replaceAll(".", "-"),
        depth,
        optional: option.optional,
        typeHtml: inlineHtml(`\`${option.type}\``),
        docHtml: docHtml(option.doc),
      },
      ...flatten(option.children, path, depth + 1),
    ];
  });
}

/**
 * Every public entry point of `whippet-lang`, generated from TSDoc.
 *
 * @example
 * api.find((module) => module.specifier === "whippet-lang/config")?.members[0]?.name; // "CONFIG_FILES"
 */
export const api: readonly ApiModuleView[] = apiReference().map(view);

/**
 * Every option of the plugin and `whippet.config.ts`, nested options included, generated from TSDoc.
 *
 * @example
 * options[0]?.path; // "context"
 */
export const options: readonly ApiOptionView[] = flatten(optionsReference(), "", 0);

/**
 * "On this page" of the options page: the top-level options.
 *
 * @example
 * optionsToc[0]?.id; // "context"
 */
export const optionsToc: readonly TocEntry[] = options.flatMap((option): TocEntry[] =>
  option.depth === 0 ? [{ depth: 2, id: option.id, text: option.path }] : [],
);
