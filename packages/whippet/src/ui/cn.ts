/**
 * `cn()` (decision 0654): joins class values like `clsx`, then drops a Tailwind class when a later one sets the same
 * thing, like `tailwind-merge`, so `cn("px-4 py-2", "px-2")` is `"py-2 px-2"` and an app's classes override a
 * component's defaults. It knows the utilities the shadcn port and most apps use, not every Tailwind plugin: a class
 * it does not know is always kept, so the worst case is a class too many, never one too few.
 */

/**
 * What `cn` accepts: strings, numbers, falsy values (skipped), arrays, and objects whose truthy keys are classes.
 *
 * @example
 * ```ts
 * const value: ClassValue = ["p-4", { "opacity-50": disabled }, null];
 * ```
 */
export type ClassValue =
  string | number | bigint | boolean | null | undefined | readonly ClassValue[] | Readonly<Record<string, unknown>>;

function isList(value: ClassValue): value is readonly ClassValue[] {
  return Array.isArray(value);
}

function collect(value: ClassValue, out: string[]): void {
  if (value === null || value === undefined || value === false || value === true || value === "") return;
  if (typeof value === "string" || typeof value === "number" || typeof value === "bigint") {
    for (const part of String(value).split(/\s+/)) if (part !== "") out.push(part);
  } else if (isList(value)) {
    for (const item of value) collect(item, out);
  } else {
    for (const [key, on] of Object.entries(value)) if (on) collect(key, out);
  }
}

const SIZES = "(?:xs|sm|base|md|lg|xl|[2-9]xl)";
const LENGTH = /^\[(?:-?[\d.]+(?:px|rem|em|%|vh|vw|dvh|svh|lvh|ch|ex|lh|pt)|length:.+|calc\(.+\))\]$/;

/** `bg-red-500`, `bg-[#fff]`, `bg-primary/90`: a color, after the other meanings of the prefix were ruled out. */
const ANY = ".+";

/**
 * Utility groups in the order they are tried: the first pattern that matches a class's base (without variants, `!`
 * and a leading `-`) gives its group. A later class of the same group, with the same variants, replaces it.
 */
const GROUPS: readonly (readonly [string, RegExp])[] = [
  [
    "display",
    /^(?:block|inline-block|inline|flex|inline-flex|table|inline-table|table-caption|table-cell|table-column|table-column-group|table-footer-group|table-header-group|table-row-group|table-row|flow-root|grid|inline-grid|contents|list-item|hidden)$/,
  ],
  ["position", /^(?:static|fixed|absolute|relative|sticky)$/],
  ["visibility", /^(?:visible|invisible|collapse)$/],
  ["sr", /^(?:sr-only|not-sr-only)$/],
  ["isolation", /^(?:isolate|isolation-auto)$/],
  ["box", /^box-(?:border|content)$/],
  ["overflow", /^overflow-(?:auto|hidden|clip|visible|scroll)$/],
  ["overflow-x", /^overflow-x-/],
  ["overflow-y", /^overflow-y-/],
  ["p", /^p-/],
  ["px", /^px-/],
  ["py", /^py-/],
  ["ps", /^ps-/],
  ["pe", /^pe-/],
  ["pt", /^pt-/],
  ["pr", /^pr-/],
  ["pb", /^pb-/],
  ["pl", /^pl-/],
  ["m", /^m-/],
  ["mx", /^mx-/],
  ["my", /^my-/],
  ["ms", /^ms-/],
  ["me", /^me-/],
  ["mt", /^mt-/],
  ["mr", /^mr-/],
  ["mb", /^mb-/],
  ["ml", /^ml-/],
  ["space-x", /^space-x-(?!reverse)/],
  ["space-y", /^space-y-(?!reverse)/],
  ["gap", /^gap-(?![xy]-)/],
  ["gap-x", /^gap-x-/],
  ["gap-y", /^gap-y-/],
  ["size", /^size-/],
  ["w", /^w-/],
  ["h", /^h-/],
  ["min-w", /^min-w-/],
  ["min-h", /^min-h-/],
  ["max-w", /^max-w-/],
  ["max-h", /^max-h-/],
  ["inset", /^inset-(?![xy]-)/],
  ["inset-x", /^inset-x-/],
  ["inset-y", /^inset-y-/],
  ["top", /^top-/],
  ["right", /^right-/],
  ["bottom", /^bottom-/],
  ["left", /^left-/],
  ["start", /^start-/],
  ["end", /^end-/],
  ["z", /^z-/],
  ["order", /^order-/],
  ["flex", /^flex-(?:\d|auto|initial|none|\[)/],
  ["flex-direction", /^flex-(?:row|row-reverse|col|col-reverse)$/],
  ["flex-wrap", /^flex-(?:wrap|wrap-reverse|nowrap)$/],
  ["grow", /^grow(?:-|$)/],
  ["shrink", /^shrink(?:-|$)/],
  ["basis", /^basis-/],
  ["grid-cols", /^grid-cols-/],
  ["grid-rows", /^grid-rows-/],
  ["grid-flow", /^grid-flow-/],
  ["auto-cols", /^auto-cols-/],
  ["auto-rows", /^auto-rows-/],
  ["col", /^col-(?:span-|auto$|\[)/],
  ["col-start", /^col-start-/],
  ["col-end", /^col-end-/],
  ["row", /^row-(?:span-|auto$|\[)/],
  ["row-start", /^row-start-/],
  ["row-end", /^row-end-/],
  ["justify-items", /^justify-items-/],
  ["justify-self", /^justify-self-/],
  ["justify", /^justify-/],
  ["content", /^content-(?:normal|center|start|end|between|around|evenly|baseline|stretch)$/],
  ["items", /^items-/],
  ["self", /^self-/],
  ["place-content", /^place-content-/],
  ["place-items", /^place-items-/],
  ["place-self", /^place-self-/],
  ["text-align", /^text-(?:left|center|right|justify|start|end)$/],
  ["text-wrap", /^text-(?:wrap|nowrap|balance|pretty)$/],
  ["text-overflow", /^(?:truncate|text-ellipsis|text-clip)$/],
  ["font-size", new RegExp(`^text-(?:${SIZES}(?:/.+)?$)`)],
  ["font-weight", /^font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[\d+\])$/],
  ["font-family", /^font-/],
  ["font-style", /^(?:italic|not-italic)$/],
  ["leading", /^leading-/],
  ["tracking", /^tracking-/],
  ["whitespace", /^whitespace-/],
  ["break", /^break-(?:normal|words|all|keep)$/],
  ["line-clamp", /^line-clamp-/],
  ["decoration", /^(?:underline|overline|line-through|no-underline)$/],
  ["underline-offset", /^underline-offset-/],
  ["text-transform", /^(?:uppercase|lowercase|capitalize|normal-case)$/],
  ["opacity", /^opacity-/],
  ["bg-attachment", /^bg-(?:fixed|local|scroll)$/],
  ["bg-clip", /^bg-clip-/],
  ["bg-repeat", /^bg-(?:repeat|no-repeat|repeat-x|repeat-y|repeat-round|repeat-space)$/],
  ["bg-size", /^bg-(?:auto|cover|contain)$/],
  ["bg-position", /^bg-(?:bottom|center|left|left-bottom|left-top|right|right-bottom|right-top|top)$/],
  ["bg-image", /^bg-(?:none|linear-|radial|conic|gradient-)/],
  ["bg-color", new RegExp(`^bg-${ANY}`)],
  ["rounded", /^rounded(?:-(?:none|xs|sm|md|lg|xl|2xl|3xl|4xl|full|\[.+\]))?$/],
  ["rounded-t", /^rounded-t(?:-|$)/],
  ["rounded-r", /^rounded-r(?:-|$)/],
  ["rounded-b", /^rounded-b(?:-|$)/],
  ["rounded-l", /^rounded-l(?:-|$)/],
  ["rounded-s", /^rounded-s(?:-|$)/],
  ["rounded-e", /^rounded-e(?:-|$)/],
  ["rounded-tl", /^rounded-tl(?:-|$)/],
  ["rounded-tr", /^rounded-tr(?:-|$)/],
  ["rounded-br", /^rounded-br(?:-|$)/],
  ["rounded-bl", /^rounded-bl(?:-|$)/],
  ["border-style", /^border-(?:solid|dashed|dotted|double|hidden|none)$/],
  ["border-w", /^border(?:-(?:\d+|\[.+(?:px|rem|em)\]))?$/],
  ["border-w-x", /^border-x(?:-\d+)?$/],
  ["border-w-y", /^border-y(?:-\d+)?$/],
  ["border-w-t", /^border-t(?:-\d+)?$/],
  ["border-w-r", /^border-r(?:-\d+)?$/],
  ["border-w-b", /^border-b(?:-\d+)?$/],
  ["border-w-l", /^border-l(?:-\d+)?$/],
  ["border-w-s", /^border-s(?:-\d+)?$/],
  ["border-w-e", /^border-e(?:-\d+)?$/],
  ["border-color", /^border-(?![xytrblse]-)/],
  ["ring-w", /^ring(?:-(?:\d+|\[.+px\]))?$/],
  ["ring-inset", /^ring-inset$/],
  ["ring-offset-w", /^ring-offset-(?:\d+|\[.+px\])$/],
  ["ring-offset-color", /^ring-offset-/],
  ["ring-color", /^ring-/],
  ["outline-style", /^outline(?:-(?:none|hidden|dashed|dotted|double|solid))?$/],
  ["outline-w", /^outline-(?:\d+|\[.+px\])$/],
  ["outline-offset", /^outline-offset-/],
  ["outline-color", /^outline-/],
  ["shadow", /^shadow(?:-(?:2xs|xs|sm|md|lg|xl|2xl|none|inner|\[.+\]))?$/],
  ["shadow-color", /^shadow-/],
  ["cursor", /^cursor-/],
  ["pointer-events", /^pointer-events-/],
  ["select", /^select-/],
  ["resize", /^resize(?:-|$)/],
  ["appearance", /^appearance-/],
  ["transition", /^transition(?:-|$)/],
  ["duration", /^duration-/],
  ["ease", /^ease-/],
  ["delay", /^delay-/],
  ["animate", /^animate-/],
  ["aspect", /^aspect-/],
  ["object-fit", /^object-(?:contain|cover|fill|none|scale-down)$/],
  ["object-position", /^object-/],
  ["fill", /^fill-/],
  ["stroke-w", /^stroke-(?:\d+)$/],
  ["stroke", /^stroke-/],
  ["list-style", /^list-(?:none|disc|decimal)$/],
  ["scroll-m", /^scroll-m[xytrblse]?-/],
  ["scroll-p", /^scroll-p[xytrblse]?-/],
  ["text-color", /^text-/],
];

/** Groups that a class also replaces: `p-4` replaces an earlier `px-2`, but `px-2` leaves `p-4` alone. */
const CONFLICTS: Readonly<Record<string, readonly string[]>> = {
  overflow: ["overflow-x", "overflow-y"],
  p: ["px", "py", "ps", "pe", "pt", "pr", "pb", "pl"],
  px: ["pr", "pl", "ps", "pe"],
  py: ["pt", "pb"],
  m: ["mx", "my", "ms", "me", "mt", "mr", "mb", "ml"],
  mx: ["mr", "ml", "ms", "me"],
  my: ["mt", "mb"],
  gap: ["gap-x", "gap-y"],
  size: ["w", "h"],
  inset: ["inset-x", "inset-y", "top", "right", "bottom", "left", "start", "end"],
  "inset-x": ["right", "left"],
  "inset-y": ["top", "bottom"],
  flex: ["grow", "shrink", "basis"],
  rounded: [
    "rounded-t",
    "rounded-r",
    "rounded-b",
    "rounded-l",
    "rounded-s",
    "rounded-e",
    "rounded-tl",
    "rounded-tr",
    "rounded-br",
    "rounded-bl",
  ],
  "rounded-t": ["rounded-tl", "rounded-tr"],
  "rounded-r": ["rounded-tr", "rounded-br"],
  "rounded-b": ["rounded-br", "rounded-bl"],
  "rounded-l": ["rounded-tl", "rounded-bl"],
  "border-w": [
    "border-w-x",
    "border-w-y",
    "border-w-t",
    "border-w-r",
    "border-w-b",
    "border-w-l",
    "border-w-s",
    "border-w-e",
  ],
  "border-w-x": ["border-w-r", "border-w-l"],
  "border-w-y": ["border-w-t", "border-w-b"],
  "font-size": ["leading"],
};

/** Splits `md:hover:!px-4` into its variants and its base, ignoring colons inside brackets. */
function split(token: string): { readonly variants: string; readonly base: string; readonly important: boolean } {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i += 1) {
    const char = token[i];
    if (char === "[" || char === "(") depth += 1;
    else if (char === "]" || char === ")") depth -= 1;
    else if (char === ":" && depth === 0) {
      parts.push(token.slice(start, i));
      start = i + 1;
    }
  }
  let base = token.slice(start);
  let important = false;
  if (base.startsWith("!")) {
    important = true;
    base = base.slice(1);
  } else if (base.endsWith("!")) {
    important = true;
    base = base.slice(0, -1);
  }
  // Variants in any order mean the same, as `dark:hover:` and `hover:dark:` do.
  return { variants: parts.sort().join(":"), base, important };
}

/**
 * How many answers each cache below keeps. Components call `cn` with the same few class lists on every render (the
 * issue list of examples/tracker called `badgeVariants` once per label per issue, decision 0890), but class names can
 * also come from data, so both caches are bounded: when one is full, its oldest entry goes.
 */
const CACHE_LIMIT = 1024;

function remember<V>(cache: Map<string, V>, key: string, value: V): V {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next();
    if (oldest.done !== true) cache.delete(oldest.value);
  }
  cache.set(key, value);
  return value;
}

/** Each base's group: finding it tries up to 150 patterns. */
const groups = new Map<string, string | null>();

/** The group of a class's base, or `null` for a class `cn` does not know (always kept). */
function groupOf(base: string): string | null {
  const known = groups.get(base);
  if (known !== undefined) return known;
  return remember(groups, base, findGroup(base));
}

function findGroup(base: string): string | null {
  const plain = base.startsWith("-") ? base.slice(1) : base;
  // `text-[14px]` is a size, `text-[#333]` a color; the same for `border-[2px]`.
  if (plain.startsWith("text-[")) return LENGTH.test(plain.slice(5)) ? "font-size" : "text-color";
  for (const [group, pattern] of GROUPS) if (pattern.test(plain)) return group;
  return null;
}

/** Each list of classes, joined by single spaces, and what `cn` made of it: the answer depends on nothing else. */
const merged = new Map<string, string>();

/**
 * Joins class values and resolves Tailwind conflicts: the last class of a group wins, per set of variants.
 *
 * @example
 * ```ts
 * cn("inline-flex h-9 px-4", size === "sm" && "h-8 px-3", className); // "inline-flex h-8 px-3 ..." when small
 * cn("bg-primary hover:bg-primary/90", "bg-destructive"); // "hover:bg-primary/90 bg-destructive"
 * cn("text-sm text-muted-foreground", "text-lg"); // "text-muted-foreground text-lg"
 * ```
 */
export function cn(...inputs: readonly ClassValue[]): string {
  const tokens: string[] = [];
  collect(inputs, tokens);
  // Tokens never hold spaces, so the joined list names them exactly.
  const list = tokens.join(" ");
  const known = merged.get(list);
  if (known !== undefined) return known;
  return remember(merged, list, resolve(tokens));
}

/** The kept tokens of a class list, in order: the last class of a group wins, per set of variants. */
function resolve(tokens: readonly string[]): string {
  const taken = new Set<string>();
  const kept: string[] = [];
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i] ?? "";
    const { variants, base, important } = split(token);
    const group = groupOf(base);
    if (group === null) {
      if (!kept.includes(token)) kept.push(token);
      continue;
    }
    const prefix = `${variants}|${important ? "!" : ""}|`;
    if (taken.has(prefix + group)) continue;
    kept.push(token);
    taken.add(prefix + group);
    for (const other of CONFLICTS[group] ?? []) taken.add(prefix + other);
  }
  return kept.reverse().join(" ");
}
