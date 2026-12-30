/**
 * Go to definition: TypeScript's definitions at the matching shadow offset, mapped back to `.whip` files. A
 * component's definition is its file; a prop's is its line in `@props`.
 */
import type { Location } from "vscode-languageserver";
import { TextDocument } from "vscode-languageserver-textdocument";
import { mapShadowRange, mapSourceOffset } from "./whippet";
import { pathToUri, type Workspace, type WhipState } from "./workspace";

function location(path: string, text: string, start: number, end: number): Location {
  const document = TextDocument.create(pathToUri(path), "", 0, text);
  return { uri: pathToUri(path), range: { start: document.positionAt(start), end: document.positionAt(end) } };
}

/**
 * The definitions of what is at `offset` in the `.whip` file `path`.
 *
 * @example
 * ```ts
 * connection.onDefinition((params) => definition(workspace, path, state, document.offsetAt(params.position)));
 * ```
 */
export function definition(workspace: Workspace, path: string, state: WhipState, offset: number): Location[] {
  const at = mapSourceOffset(state.file.shadow.mappings, offset);
  if (at === null) return [];
  const found = state.service.getDefinitionAtPosition(state.shadowName, at.offset) ?? [];
  const locations: Location[] = [];
  for (const target of found) {
    const { start, length } = target.textSpan;
    const whip = workspace.whipOf(target.fileName);
    if (whip === null) {
      const text = workspace.text(target.fileName);
      if (text !== undefined) locations.push(location(target.fileName, text, start, start + length));
      continue;
    }
    const other = whip === path ? state : workspace.whip(whip);
    if (other === undefined) continue;
    const mapped = mapShadowRange(other.file.shadow.mappings, start, start + length);
    if (mapped !== null) {
      locations.push(location(whip, other.file.source, mapped.start, mapped.end));
    } else if (whip !== path) {
      // Generated scaffold, such as the declared default export another file's component resolves to: the
      // template itself is the definition.
      locations.push(location(whip, other.file.source, 0, 0));
    }
  }
  const seen = new Set<string>();
  return locations.filter((found) => {
    const key = JSON.stringify(found);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
