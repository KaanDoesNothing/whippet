/**
 * prettier-plugin-whippet: prints `.whip` files in Whippet's canonical style, with the embedded TypeScript
 * formatted by Prettier's own TypeScript support. Used by `whippet fmt`, and usable from any Prettier 3 config.
 *
 * @example
 * ```ts
 * import * as prettier from "prettier";
 * import * as whippet from "prettier-plugin-whippet";
 *
 * await prettier.format("p(  class=\"x\" ) Hi", { parser: "whippet", plugins: [whippet] }); // 'p(class="x") Hi\n'
 * ```
 */
import type { Doc, Parser, Printer, SupportLanguage } from "prettier";
import { utils } from "prettier/doc";
import { formatCode, type TextToDoc } from "./embed";
import { parseWhippet, type WhippetRoot } from "./parse";
import { printFile, type FormattedCode } from "./print";

export { WhippetSyntaxError, type WhippetRoot } from "./parse";

/**
 * The language Prettier picks this plugin for: `.whip` files.
 *
 * @example
 * ```ts
 * languages[0]?.extensions; // [".whip"]
 * ```
 */
export const languages: SupportLanguage[] = [
  { name: "Whippet", parsers: ["whippet"], extensions: [".whip"], vscodeLanguageIds: ["whippet"] },
];

/**
 * The `whippet` parser. It refuses a file with errors by throwing {@link WhippetSyntaxError}.
 *
 * @example
 * ```ts
 * await prettier.format(text, { parser: "whippet", plugins: [whippet] });
 * ```
 */
export const parsers: Record<string, Parser<WhippetRoot>> = {
  whippet: {
    parse: (text, options) => parseWhippet(text, filename(options.filepath)),
    astFormat: "whippet",
    locStart: () => 0,
    locEnd: (node) => node.source.text.length,
  },
};

/** Prettier types `filepath` as a string, but it is missing when formatting text without a file. */
function filename(filepath: unknown): string {
  return typeof filepath === "string" ? filepath : "input.whip";
}

function isRoot(node: unknown): node is WhippetRoot {
  return typeof node === "object" && node !== null && "type" in node && node.type === "WhippetRoot";
}

function toDoc(root: WhippetRoot, printWidth: number, formatted?: FormattedCode): Doc {
  const text = printFile(root.file, root.source, formatted === undefined ? { printWidth } : { printWidth, formatted });
  // Line breaks are literal: indentation is already in the text, and code inside template literals must keep
  // its exact whitespace, which a hard line break would trim.
  return utils.replaceEndOfLine(text);
}

/**
 * The `whippet` printer. Embedded code is formatted in `embed`; `print` is used when that is turned off.
 *
 * @example
 * ```ts
 * await prettier.format(text, { parser: "whippet", plugins: [whippet], embeddedLanguageFormatting: "off" });
 * ```
 */
export const printers: Record<string, Printer<WhippetRoot>> = {
  whippet: {
    print: (path, options) => toDoc(path.node, options.printWidth),
    embed: (path, options) => {
      const node: unknown = path.node;
      if (!isRoot(node)) return null;
      const printWidth = options.printWidth ?? 80;
      return async (textToDoc: TextToDoc) =>
        toDoc(node, printWidth, await formatCode(node.file, textToDoc, printWidth));
    },
    // The root is the only node Prettier needs to visit; the Whippet tree is printed in one go.
    getVisitorKeys: () => [],
  },
};

/**
 * The plugin as one object.
 *
 * @example
 * ```ts
 * import whippet from "prettier-plugin-whippet";
 * await prettier.format(text, { parser: "whippet", plugins: [whippet] });
 * ```
 */
const plugin = { languages, parsers, printers };
export default plugin;
