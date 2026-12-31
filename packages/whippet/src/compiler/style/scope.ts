/**
 * Scopes a stylesheet to one component (decision 0150). A small structural walk over plain CSS, after any
 * preprocessor has run: it finds rules, at-rules and declarations, rewrites selectors with `selector.ts`, renames
 * `@keyframes` and the animations that use them, and reports the few things a component stylesheet must not
 * contain. Values and declarations are copied as written.
 */
import { findStop, matchBrace, skipTrivia, stripComments } from "./lex";
import { scopeSelectorList, unwrapGlobalSelectors } from "./selector";

/**
 * A problem found in the stylesheet; `start` and `end` are offsets into the CSS text.
 *
 * @example
 * ```ts
 * for (const problem of scopeCss(css, "data-w-c1").problems) console.warn(problem.message, problem.start);
 * ```
 */
export interface CssProblem {
  readonly message: string;
  readonly start: number;
  readonly end: number;
  readonly suggestion?: string;
}

/**
 * Result of {@link scopeCss}.
 *
 * @example
 * ```ts
 * const scoped: ScopedCss = scopeCss(".card { padding: 1rem }", "data-w-c1");
 * scoped.problems.length; // 0
 * ```
 */
export interface ScopedCss {
  readonly css: string;
  readonly problems: readonly CssProblem[];
}

/** At-rules whose block holds rules (or declarations, when nested in a rule), scoped like the surrounding level. */
const GROUPING = new Set(["media", "supports", "container", "layer", "scope", "document", "starting-style"]);
const KEYFRAMES = /^(?:-[a-z]+-)?keyframes$/;
const ANIMATION = /^(?:-[a-z]+-)?animation(?:-name)?$/i;

interface Walk {
  readonly css: string;
  /** The scope attribute, or `null` for `@style global`. */
  readonly attribute: string | null;
  /** Local keyframe names and their scoped names. */
  readonly keyframes: ReadonlyMap<string, string>;
  readonly out: string[];
  readonly problems: CssProblem[];
}

type Level = "top" | "rule";

function problem(w: Walk, message: string, start: number, end: number, suggestion?: string): void {
  w.problems.push(suggestion === undefined ? { message, start, end } : { message, start, end, suggestion });
}

/** Every `@keyframes name` in the sheet, renamed with the attribute's hash so two components never clash. */
function localKeyframes(css: string, attribute: string | null): Map<string, string> {
  const names = new Map<string, string>();
  if (attribute === null) return names;
  const suffix = attribute.replace(/^data-w-/, "");
  for (const match of stripComments(css).matchAll(/@(?:-[a-z]+-)?keyframes\s+(-?[A-Za-z_][\w-]*)/g)) {
    const name = match[1];
    if (name !== undefined) names.set(name, `${name}-${suffix}`);
  }
  return names;
}

function renameAnimations(w: Walk, declaration: string): string {
  const colon = declaration.indexOf(":");
  if (w.keyframes.size === 0 || colon === -1 || !ANIMATION.test(declaration.slice(0, colon).trim())) {
    return declaration;
  }
  const value = declaration
    .slice(colon + 1)
    .replace(/(^|[\s,])(-?[A-Za-z_][\w-]*)(?=$|[\s,!])/g, (all, before: string, name: string) => {
      const renamed = w.keyframes.get(name);
      return renamed === undefined ? all : before + renamed;
    });
  return declaration.slice(0, colon + 1) + value;
}

function rewriteSelectors(w: Walk, prelude: string): string {
  return w.attribute === null ? unwrapGlobalSelectors(prelude) : scopeSelectorList(prelude, w.attribute);
}

/** An at-rule starting at `start` (`@`); returns the index after it. */
function atRule(w: Walk, start: number, end: number, level: Level): number {
  const { css } = w;
  const name = (/^@([\w-]+)/.exec(css.slice(start, end))?.[1] ?? "").toLowerCase();
  const stop = findStop(css, start, end);
  if (stop.char !== "{") {
    if (name === "import") {
      problem(
        w,
        "`@import` cannot be used inside `@style`.",
        start,
        stop.index,
        'Import the stylesheet in the file instead: `@import "./theme.css"` before the other sections.',
      );
    } else if (name !== "charset") {
      // `@charset` means nothing inside a combined stylesheet, so it is dropped; anything else is copied.
      w.out.push(css.slice(start, stop.index) + (stop.char === ";" ? ";" : ""));
    }
    return stop.char === ";" ? stop.index + 1 : stop.index;
  }
  const close = blockEnd(w, stop.index, end);
  let prelude = css.slice(start, stop.index);
  if (GROUPING.has(name)) {
    w.out.push(prelude, "{");
    walk(w, stop.index + 1, close, level);
    w.out.push("}");
  } else {
    if (KEYFRAMES.test(name)) {
      prelude = prelude.replace(/(keyframes\s+)(-?[A-Za-z_][\w-]*)/i, (all, head: string, local: string) => {
        const renamed = w.keyframes.get(local);
        return renamed === undefined ? all : head + renamed;
      });
    }
    // Keyframes, @font-face, @page, @property and unknown at-rules: their body is copied unchanged.
    w.out.push(prelude, css.slice(stop.index, Math.min(close + 1, end)));
  }
  return close + 1;
}

/** The `}` closing the block at `open`, reporting an unclosed block and treating it as closed at `end`. */
function blockEnd(w: Walk, open: number, end: number): number {
  const close = matchBrace(w.css, open, end);
  if (close !== -1) return close;
  problem(w, "This block is never closed.", open, open + 1, "Add the missing `}`.");
  return end;
}

/** Statements from `start` to `end`: rules and at-rules at the top level, declarations too inside a rule. */
function walk(w: Walk, start: number, end: number, level: Level): void {
  const { css } = w;
  let i = start;
  while (i < end) {
    const next = skipTrivia(css, i, end);
    w.out.push(css.slice(i, next));
    i = next;
    if (i >= end) return;
    if (css[i] === "}") {
      problem(w, "This `}` closes no block.", i, i + 1, "Remove it, or add the `{` it belongs to.");
      i += 1;
      continue;
    }
    if (css[i] === "@") {
      i = atRule(w, i, end, level);
      continue;
    }
    const stop = findStop(css, i, end);
    if (stop.char === "{") {
      const close = blockEnd(w, stop.index, end);
      w.out.push(rewriteSelectors(w, css.slice(i, stop.index)), "{");
      walk(w, stop.index + 1, close, "rule");
      w.out.push("}");
      i = close + 1;
    } else if (level === "rule") {
      w.out.push(renameAnimations(w, css.slice(i, stop.index)) + (stop.char === ";" ? ";" : ""));
      i = stop.char === ";" ? stop.index + 1 : stop.index;
    } else {
      problem(
        w,
        "A declaration must be inside a rule.",
        i,
        stop.index,
        "Put it in a rule such as `.card { ... }`, or in `:root { ... }` for custom properties.",
      );
      i = stop.char === ";" ? stop.index + 1 : stop.index;
    }
  }
}

/**
 * Scopes plain CSS to the elements that carry `attribute`, or only checks it when `attribute` is `null`
 * (`@style global`). Selectors get the attribute on every compound, local `@keyframes` get a suffix, and the
 * `animation` declarations of the same sheet follow the new names.
 *
 * @example
 * ```ts
 * scopeCss(".card { color: red }", "data-w-1x2y3z").css; // ".card[data-w-1x2y3z] { color: red }"
 * ```
 */
export function scopeCss(css: string, attribute: string | null): ScopedCss {
  const w: Walk = { css, attribute, keyframes: localKeyframes(css, attribute), out: [], problems: [] };
  walk(w, 0, css.length, "top");
  return { css: w.out.join(""), problems: w.problems };
}
