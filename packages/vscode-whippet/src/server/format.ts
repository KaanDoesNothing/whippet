/**
 * Document formatting through Prettier and `prettier-plugin-whippet`, with the project's Prettier config, the
 * same result as `whippet fmt` (decision 0235).
 */
import * as prettier from "prettier";
import * as whippet from "prettier-plugin-whippet";
import type { TextEdit } from "vscode-languageserver";
import type { TextDocument } from "vscode-languageserver-textdocument";
import { parse } from "./whippet";

/**
 * The edits that format a `.whip` document: one edit replacing the whole text, or none when it is already
 * formatted or does not parse (formatting a file with errors could lose code, decision 0070). The editor's tab
 * settings are not used: Whippet indents with two spaces whatever the editor prefers.
 *
 * @example
 * ```ts
 * connection.onDocumentFormatting((params) => format(document, path));
 * ```
 */
export async function format(document: TextDocument, path: string): Promise<TextEdit[]> {
  const text = document.getText();
  if (parse(text, path).diagnostics.some((d) => d.severity === "error")) return [];
  const config = (await prettier.resolveConfig(path, { editorconfig: true })) ?? {};
  const formatted = await prettier.format(text, {
    ...config,
    filepath: path,
    parser: "whippet",
    plugins: [whippet],
  });
  // The formatter refuses to write anything that no longer parses, as `whippet fmt` does (decision 0073).
  if (formatted === text || parse(formatted, path).diagnostics.some((d) => d.severity === "error")) return [];
  return [{ range: { start: { line: 0, character: 0 }, end: document.positionAt(text.length) }, newText: formatted }];
}
