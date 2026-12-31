/**
 * The options of a `fetch` line (decision 0502): an object literal after the URL, checked like transition options.
 * Its values are evaluated where the fetch runs (on the server for its first render, then in the browser), so they
 * may read client state; only the names are fixed, and literal values are checked here.
 */
import type { Code } from "../ast";
import { referenceSpan, report, type LiveCheck } from "../live/check-server";
import { closest } from "../parse/suggest";
import { isNode, parseCode, type AstNode } from "../ts";

/** The options a `fetch` line takes, in the order the docs list them. */
export const FETCH_OPTIONS: readonly string[] = [
  "server",
  "lazy",
  "immediate",
  "key",
  "pick",
  "default",
  "dedupe",
  "headers",
  "credentials",
  "timeout",
];

/** Literal values an option must have when it is written as a literal. */
const LITERALS: Readonly<Record<string, readonly (string | boolean)[]>> = {
  server: [true, false],
  lazy: [true, false],
  immediate: [true, false],
  dedupe: ["cancel", "defer"],
  credentials: ["same-origin", "include", "omit"],
};

function keyOf(property: AstNode): string | null {
  if (property.type !== "Property" || property.computed === true || property.method === true) return null;
  const key = property.key;
  if (!isNode(key)) return null;
  if (key.type === "Identifier" && typeof key.name === "string") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

function show(value: string | boolean): string {
  return typeof value === "string" ? `"${value}"` : String(value);
}

/** A literal option value that is not one of its allowed values; returns true when it reported. */
function badLiteral(c: LiveCheck, code: Code, key: string, value: AstNode): boolean {
  const allowed = LITERALS[key];
  if (allowed === undefined || value.type !== "Literal") return false;
  const literal = value.value;
  if ((typeof literal === "string" || typeof literal === "boolean") && allowed.includes(literal)) return false;
  report(
    c,
    "WHIP3025",
    `\`${key}\` of a \`fetch\` line is ${allowed.map(show).join(" or ")}.`,
    referenceSpan(c, code, value),
    `Write \`${key}: ${show(allowed[0] ?? "")}\`.`,
  );
  return true;
}

/** `pick` written as a literal must be an array of field names in quotes. */
function badPick(c: LiveCheck, code: Code, value: AstNode): boolean {
  if (value.type !== "ArrayExpression") return false;
  const elements = Array.isArray(value.elements) ? (value.elements as unknown[]) : [];
  if (elements.every((element) => isNode(element) && element.type === "Literal" && typeof element.value === "string")) {
    return false;
  }
  report(
    c,
    "WHIP3025",
    "`pick` lists field names in quotes.",
    referenceSpan(c, code, value),
    'Write `pick: ["id", "title"]`.',
  );
  return true;
}

/**
 * Checks the options of a `fetch` line: an object literal with known names, and literal values that are allowed.
 * Returns false when it reported a problem.
 *
 * @example
 * ```ts
 * checkFetchOptions(check, line.options); // true for `{ lazy: true, pick: ["id"] }`
 * ```
 */
export function checkFetchOptions(c: LiveCheck, code: Code): boolean {
  const node = parseCode(code.code, "expression");
  // A syntax error was reported by the parser already.
  if (node === null) return false;
  if (node.type !== "ObjectExpression") {
    report(
      c,
      "WHIP3025",
      "The options of a `fetch` line must be an object literal.",
      code.span,
      "Write them in place, as in `fetch posts = `/api/posts`, { lazy: true }`.",
    );
    return false;
  }
  let ok = true;
  const properties = Array.isArray(node.properties) ? (node.properties as unknown[]).filter(isNode) : [];
  for (const property of properties) {
    const key = keyOf(property);
    if (key === null) {
      report(
        c,
        "WHIP3025",
        "The options of a `fetch` line need plain names, so the compiler can check them.",
        referenceSpan(c, code, property),
        "Write each option by name, as in `{ lazy: true }`.",
      );
      ok = false;
      continue;
    }
    if (!FETCH_OPTIONS.includes(key)) {
      const guess = closest(key, FETCH_OPTIONS);
      report(
        c,
        "WHIP3025",
        `A \`fetch\` line has no option \`${key}\`.`,
        referenceSpan(c, code, property),
        guess === null
          ? `Its options are ${FETCH_OPTIONS.map((name) => `\`${name}\``).join(", ")}.`
          : `Did you mean \`${guess}\`?`,
      );
      ok = false;
      continue;
    }
    const value = isNode(property.value) ? property.value : null;
    if (value !== null && (badLiteral(c, code, key, value) || (key === "pick" && badPick(c, code, value)))) ok = false;
  }
  return ok;
}
