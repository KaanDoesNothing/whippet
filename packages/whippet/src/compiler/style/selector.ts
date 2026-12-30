/**
 * Rewrites a selector list so it matches only elements of one component (decision 0150): every compound
 * selector gains the component's attribute, as in Svelte, so `.card p` becomes `.card[data-w-x] p[data-w-x]`.
 *
 * Left alone: `:global(...)`, whose content is written out unscoped; compounds containing `&`, which refer to an
 * already scoped parent rule; and `:root`, `html` and `body`, which exist once per document.
 */
import { skipAtom, stripComments } from "./lex";

/** One compound selector and the combinator text (whitespace, `>`, `+`, `~`) written before it. */
interface Part {
  readonly before: string;
  readonly compound: string;
}

const COMBINATOR = /[\s>+~]/;
const DOCUMENT_ELEMENT = /^(?::root|html|body)(?![\w-])/i;

/**
 * Splits `text` at top-level occurrences of characters matching `at`, outside strings, escapes, parentheses
 * and brackets. Returns the pieces with the separators kept in `separators`.
 */
function splitTopLevel(text: string, at: (char: string) => boolean): { pieces: string[]; separators: string[] } {
  const pieces: string[] = [];
  const separators: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const skipped = skipAtom(text, i, text.length);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const char = text[i] ?? "";
    if (char === "(" || char === "[") depth += 1;
    else if ((char === ")" || char === "]") && depth > 0) depth -= 1;
    else if (depth === 0 && at(char)) {
      let j = i;
      while (j < text.length && at(text[j] ?? "")) j += 1;
      pieces.push(text.slice(start, i));
      separators.push(text.slice(i, j));
      start = j;
      i = j;
      continue;
    }
    i += 1;
  }
  pieces.push(text.slice(start));
  return { pieces, separators };
}

/** The compounds of one complex selector with their combinators. A leading combinator (`> a`) is kept. */
function compounds(selector: string): Part[] {
  const { pieces, separators } = splitTopLevel(selector, (char) => COMBINATOR.test(char));
  const parts: Part[] = [];
  let before = "";
  pieces.forEach((piece, i) => {
    if (piece === "") before += separators[i] ?? "";
    else {
      parts.push({ before, compound: piece });
      before = separators[i] ?? "";
    }
  });
  if (before !== "") parts.push({ before, compound: "" });
  return parts;
}

/** Index of the first top-level `:` or `&` in a compound, or `-1`. */
function topLevelIndex(compound: string, wanted: string): number {
  let depth = 0;
  let i = 0;
  while (i < compound.length) {
    const skipped = skipAtom(compound, i, compound.length);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const char = compound[i];
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    else if (depth === 0 && char === wanted) return i;
    i += 1;
  }
  return -1;
}

/** `:global(x)` anywhere at the top level of a compound becomes `x`; returns `null` when there is none. */
function unwrapGlobal(compound: string): string | null {
  const marker = ":global(";
  if (!compound.toLowerCase().includes(marker)) return null;
  let out = "";
  let i = 0;
  let found = false;
  while (i < compound.length) {
    if (compound.slice(i, i + marker.length).toLowerCase() === marker) {
      let depth = 1;
      let j = i + marker.length;
      while (j < compound.length && depth > 0) {
        const skipped = skipAtom(compound, j, compound.length);
        if (skipped !== j) {
          j = skipped;
          continue;
        }
        if (compound[j] === "(") depth += 1;
        else if (compound[j] === ")") depth -= 1;
        j += 1;
      }
      out += compound.slice(i + marker.length, depth === 0 ? j - 1 : j).trim();
      i = j;
      found = true;
      continue;
    }
    const skipped = skipAtom(compound, i, compound.length);
    out += compound.slice(i, Math.max(skipped, i + 1));
    i = Math.max(skipped, i + 1);
  }
  return found ? out : null;
}

/** Adds `[attribute]` to one compound, before its pseudo-classes and pseudo-elements. */
function scopeCompound(compound: string, attribute: string): string {
  if (compound === "") return compound;
  const global = unwrapGlobal(compound);
  if (global !== null) return global;
  if (topLevelIndex(compound, "&") !== -1 || DOCUMENT_ELEMENT.test(compound)) return compound;
  const marker = `[${attribute}]`;
  // `*` matches every element; on its own it adds nothing to the attribute, so it is replaced.
  const rest = compound.startsWith("*") ? compound.slice(1) : compound;
  const colon = topLevelIndex(rest, ":");
  return colon === -1 ? rest + marker : rest.slice(0, colon) + marker + rest.slice(colon);
}

/**
 * Scopes every selector of a comma-separated list. Comments are dropped; other text, including whitespace
 * around combinators, is kept as written.
 *
 * @example
 * ```ts
 * scopeSelectorList(".card > h2, a:hover", "data-w-x"); // ".card[data-w-x] > h2[data-w-x], a[data-w-x]:hover"
 * scopeSelectorList(".card :global(.icon)", "data-w-x"); // ".card[data-w-x] .icon"
 * ```
 */
export function scopeSelectorList(list: string, attribute: string): string {
  const { pieces, separators } = splitTopLevel(stripComments(list), (char) => char === ",");
  return pieces
    .map((selector, i) => {
      const leading = /^\s*/.exec(selector)?.[0] ?? "";
      const trailing = /\s*$/.exec(selector.slice(leading.length))?.[0] ?? "";
      const core = selector.slice(leading.length, selector.length - trailing.length);
      const scoped = compounds(core)
        .map((part) => part.before + scopeCompound(part.compound, attribute))
        .join("");
      return leading + scoped + trailing + (separators[i] ?? "");
    })
    .join("");
}

/**
 * Removes `:global(...)` wrappers without scoping anything, for `@style global` where they are allowed but
 * mean nothing.
 *
 * @example
 * ```ts
 * unwrapGlobalSelectors(":global(.a) b"); // ".a b"
 * ```
 */
export function unwrapGlobalSelectors(list: string): string {
  const { pieces, separators } = splitTopLevel(list, (char) => COMBINATOR.test(char) || char === ",");
  return pieces.map((piece, i) => (unwrapGlobal(piece) ?? piece) + (separators[i] ?? "")).join("");
}
