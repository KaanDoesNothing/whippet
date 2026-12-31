/**
 * The emoji half of the loader (decision 0510), next to the icons' (0463): in a template that imports `emoji` from
 * `whippet-lang/emoji`, every `emoji.name` read in embedded code is looked up, and an unknown name is WHIP3030 at
 * its exact position with the closest name. `whippet check` reports the same mistake as a type error; this check
 * makes `whippet dev`, `whippet build` and tests stop at it too.
 */
import type { Code } from "../compiler/ast";
import { codeSpan } from "../compiler/codegen/positions";
import type { Diagnostic } from "../compiler/diagnostics";
import { parse } from "../compiler/index";
import { closest } from "../compiler/parse/suggest";
import { emoji } from "./index";

/** The entry point templates import `emoji` from. */
export const EMOJI_MODULE = "whippet-lang/emoji";

/** The local names `emoji` is imported under: `{ emoji }` or `{ emoji as e }`. */
function localNames(statement: string): string[] {
  const list = /\{([^}]*)\}/.exec(statement)?.[1] ?? "";
  const names: string[] = [];
  for (const part of list.split(",")) {
    const match = /^\s*emoji(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*$/.exec(part);
    if (match !== null) names.push(match[1] ?? "emoji");
  }
  return names;
}

/** Every piece of embedded code in a syntax tree, found by shape so new node kinds are covered too. */
function* codes(node: unknown): Generator<Code> {
  if (Array.isArray(node)) {
    for (const item of node) yield* codes(item);
    return;
  }
  if (typeof node !== "object" || node === null) return;
  if (Reflect.get(node, "kind") === "Code" && typeof Reflect.get(node, "code") === "string") {
    // Checked just above: a node of kind "Code" with its text is the parser's `Code`.
    yield node as Code;
    return;
  }
  for (const [key, value] of Object.entries(node)) if (key !== "span") yield* codes(value);
}

const KNOWN: ReadonlySet<string> = new Set(Object.keys(emoji));
let candidates: readonly string[] | null = null;

/**
 * The WHIP3030 diagnostics of one template. Templates that do not import `emoji` are not parsed again.
 *
 * @example
 * ```ts
 * const problems = templateEmoji(source, "app/pages/index.whip");
 * ```
 */
export function templateEmoji(source: string, filename: string): Diagnostic[] {
  if (!source.includes(EMOJI_MODULE)) return [];
  const { file } = parse(source, filename);
  const names = file.imports
    .filter((item) => item.source === EMOJI_MODULE && !item.typeOnly)
    .flatMap((item) => localNames(item.statement.code));
  if (names.length === 0) return [];
  // A read of a member right after one of the local names, not after a dot (`x.emoji.joy` is another object).
  const read = new RegExp(`(?<![\\w$.])(?:${names.join("|")})\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, "g");
  const diagnostics: Diagnostic[] = [];
  for (const code of codes(file)) {
    for (const match of code.code.matchAll(read)) {
      const name = match[1] ?? "";
      if (KNOWN.has(name)) continue;
      candidates ??= [...KNOWN];
      const suggestion = closest(name, candidates);
      const at = match.index + match[0].length - name.length;
      diagnostics.push({
        code: "WHIP3030",
        severity: "error",
        message: `There is no emoji named "${name}".`,
        span: codeSpan(source, code, at, name.length),
        suggestion:
          suggestion === null
            ? "Names are camelCase shortcodes or descriptions, such as emoji.joy or emoji.thumbsUp; the editor completes them."
            : `Did you mean emoji.${suggestion}?`,
      });
    }
  }
  return diagnostics;
}
