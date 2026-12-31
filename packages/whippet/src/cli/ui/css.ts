/**
 * The `cssVars` and `css` fields of shadcn/ui registry items (decision 0679): CSS variables for the theme, light and
 * dark blocks, and rules such as `@layer base { ... }`, which `whippet ui add` merges into the app's stylesheet. A
 * value from a registry is data: names, selectors and values that could break out of their declaration are refused.
 */

/** Variables by block, without the leading `--`: `{ light: { sidebar: "oklch(0.985 0 0)" } }`. */
export interface CssVars {
  readonly theme?: Readonly<Record<string, string>>;
  readonly light?: Readonly<Record<string, string>>;
  readonly dark?: Readonly<Record<string, string>>;
}

/** Rules as nested objects: `{ "@layer base": { body: { "letter-spacing": "var(--tracking-normal)" } } }`. */
export interface CssRules {
  readonly [selector: string]: string | CssRules;
}

const NAME = /^[a-z0-9][a-z0-9-]*$/i;
const UNSAFE = /[{};<>\\]|\/\*|\*\//;

function record(value: unknown): Record<string, string> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const [name, entry] of Object.entries(value)) {
    if (!NAME.test(name) || typeof entry !== "string" || UNSAFE.test(entry)) return null;
    out[name] = entry.trim();
  }
  return out;
}

/**
 * The `cssVars` of an item, or a problem when a name or value is not safe CSS. `undefined` stays `null`.
 *
 * @example
 * ```ts
 * parseCssVars({ light: { sidebar: "oklch(0.985 0 0)" } }); // { light: { sidebar: "oklch(0.985 0 0)" } }
 * parseCssVars({ light: { x: "red; } body { color: red" } }); // "..."
 * ```
 */
export function parseCssVars(value: unknown): CssVars | string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return "cssVars is not an object.";
  const out: Record<string, Record<string, string>> = {};
  for (const block of ["theme", "light", "dark"] as const) {
    const raw: unknown = Reflect.get(value, block);
    if (raw === undefined) continue;
    const parsed = record(raw);
    if (parsed === null) return `cssVars.${block} has a name or a value that is not a plain CSS value.`;
    out[block] = parsed;
  }
  return out;
}

/**
 * The `css` of an item, or a problem when a selector, property or value is not safe CSS.
 *
 * @example
 * ```ts
 * parseCss({ "@layer base": { body: { "letter-spacing": "0.01em" } } });
 * ```
 */
export function parseCss(value: unknown, depth = 0): CssRules | string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value) || depth > 4) return "css is not an object of rules.";
  const out: Record<string, string | CssRules> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key.trim() === "" || UNSAFE.test(key))
      return `css has a selector or property that is not plain CSS: ${JSON.stringify(key)}.`;
    if (typeof entry === "string") {
      if (UNSAFE.test(entry)) return `css has a value that is not plain CSS: ${JSON.stringify(entry)}.`;
      out[key] = entry.trim();
      continue;
    }
    const nested = parseCss(entry, depth + 1);
    if (typeof nested === "string") return nested;
    if (nested !== null) out[key] = nested;
  }
  return out;
}

function rulesText(rules: CssRules, indent: string): string {
  return Object.entries(rules)
    .map(([key, entry]) =>
      typeof entry === "string"
        ? `${indent}${key}: ${entry};`
        : `${indent}${key} {\n${rulesText(entry, `${indent}  `)}\n${indent}}`,
    )
    .join("\n");
}

/** The offset of the `}` that closes the block whose `{` is at `open`. */
function closingBrace(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

const BLOCKS: readonly (readonly [keyof CssVars, string])[] = [
  ["theme", "@theme inline"],
  ["light", ":root"],
  ["dark", ".dark"],
];

/**
 * `css` with the variables and rules added: a variable the stylesheet already declares is left as it is (the app's
 * theme wins), others go into the existing `@theme inline`, `:root` or `.dark` block, or a new one at the end; a rule
 * block already present word for word is not repeated. Running it twice changes nothing the second time.
 *
 * @example
 * ```ts
 * mergeStylesheet(":root {\n  --radius: 0.5rem;\n}\n", { light: { sidebar: "white" } }, {});
 * // ":root {\n  --radius: 0.5rem;\n  --sidebar: white;\n}\n"
 * ```
 */
export function mergeStylesheet(css: string, vars: CssVars, rules: CssRules): string {
  let out = css;
  for (const [block, selector] of BLOCKS) {
    const head = new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`, "m").exec(out);
    const close = head === null ? -1 : closingBrace(out, head.index + head[0].length - 1);
    // A variable counts as declared when its own block has it: `.dark` may set what `:root` sets.
    const inside = head === null || close === -1 ? "" : out.slice(head.index, close);
    const declared = Object.entries(vars[block] ?? {}).filter(([name]) => !new RegExp(`--${name}\\s*:`).test(inside));
    if (declared.length === 0) continue;
    const lines = declared.map(([name, value]) => `  --${name}: ${value};`).join("\n");
    if (head === null || close === -1) {
      out = `${out.replace(/\s*$/, "")}\n\n${selector} {\n${lines}\n}\n`;
    } else {
      const before = out.slice(0, close).replace(/\s*$/, "");
      out = `${before}\n${lines}\n${out.slice(close)}`;
    }
  }
  const text = rulesText(rules, "");
  if (text !== "" && !out.includes(text)) out = `${out.replace(/\s*$/, "")}\n\n${text}\n`;
  return out;
}
