/**
 * Hover: TypeScript's quick info for whatever the cursor is on in embedded code, a prop of `@props`, or a prop
 * name in a component call, asked at the matching shadow offset.
 */
import ts from "typescript";
import type { Hover } from "vscode-languageserver";
import type { TextDocument } from "vscode-languageserver-textdocument";
import { offsetsToRange } from "./convert";
import { mapShadowRange, mapSourceOffset } from "./whippet";
import type { WhipState } from "./workspace";

/**
 * Type text without the shadow's `$$` prefixes, so `$$Component<$$Props>` reads `Component<Props>`.
 *
 * @example
 * ```ts
 * cleanTypeText("const StatTile: $$Component<{ label: string }>"); // "const StatTile: Component<{ label: string }>"
 * ```
 */
export function cleanTypeText(text: string): string {
  return text.replace(/\$\$(?=[A-Za-z])/g, "");
}

/**
 * The hover at `offset` of a `.whip` document, or `null` outside embedded code.
 *
 * @example
 * ```ts
 * connection.onHover((params) => hover(state, document, document.offsetAt(params.position)));
 * ```
 */
export function hover(state: WhipState, document: TextDocument, offset: number): Hover | null {
  const mappings = state.file.shadow.mappings;
  const at = mapSourceOffset(mappings, offset);
  if (at === null) return null;
  const info = state.service.getQuickInfoAtPosition(state.shadowName, at.offset);
  if (info === undefined) return null;
  const signature = cleanTypeText(ts.displayPartsToString(info.displayParts));
  const documentation = ts.displayPartsToString(info.documentation);
  const value = ["```typescript", signature, "```", ...(documentation === "" ? [] : ["", documentation])].join("\n");
  const span = mapShadowRange(mappings, info.textSpan.start, info.textSpan.start + info.textSpan.length);
  return {
    contents: { kind: "markdown", value },
    ...(span === null ? {} : { range: offsetsToRange(document, span.start, span.end) }),
  };
}
