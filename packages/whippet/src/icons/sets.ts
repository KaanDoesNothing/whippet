/**
 * Icon sets (decision 0463): Iconify's JSON packages, `@iconify-json/<prefix>`, installed by the project as
 * optional dependencies. The loader reads a set the first time a template names one of its icons and keeps it for
 * the life of the process; only the icons a template uses end up in its compiled module.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * One icon, ready to inline: the SVG elements inside `<svg>` and the size of its view box.
 *
 * @example
 * ```ts
 * const check: IconData = { body: '<path d="M20 6L9 17l-5-5"/>', width: 24, height: 24 };
 * ```
 */
export interface IconData {
  readonly body: string;
  readonly width: number;
  readonly height: number;
}

/**
 * What a name finds: the icon, or why there is none, with the closest name of the set when one is near.
 *
 * @example
 * ```ts
 * const missing: IconLookup = { kind: "unknown-icon", suggestion: "check" };
 * ```
 */
export type IconLookup =
  | { readonly kind: "found"; readonly icon: IconData }
  | { readonly kind: "invalid-name" }
  | { readonly kind: "unknown-set"; readonly packageName: string }
  | { readonly kind: "unknown-icon"; readonly suggestion: string | null };

interface IconEntry {
  readonly body?: unknown;
  readonly parent?: unknown;
  readonly width?: unknown;
  readonly height?: unknown;
  readonly hFlip?: unknown;
  readonly vFlip?: unknown;
  readonly rotate?: unknown;
}

interface IconSet {
  readonly icons: Readonly<Record<string, IconEntry>>;
  readonly aliases: Readonly<Record<string, IconEntry>>;
  readonly width: number;
  readonly height: number;
}

/** `prefix:name`, both in Iconify's alphabet: lower case letters, digits and `-`. */
const NAME = /^([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

const sets = new Map<string, IconSet | null>();

const isRecord = (value: unknown): value is Record<string, IconEntry> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && value > 0 ? value : fallback;

function resolveFrom(name: string, folder: string): string | null {
  try {
    return Bun.resolveSync(name, folder);
  } catch {
    return null;
  }
}

/** The set of `prefix` as the project at `root` has it installed, or `null`. */
function iconSet(prefix: string, root: string): IconSet | null {
  const key = `${root}\0${prefix}`;
  if (sets.has(key)) return sets.get(key) ?? null;
  const specifier = `@iconify-json/${prefix}/icons.json`;
  const path = resolveFrom(specifier, join(root, "package.json")) ?? resolveFrom(specifier, import.meta.dir);
  let set: IconSet | null = null;
  if (path !== null) {
    const json: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof json === "object" && json !== null) {
      const icons: unknown = Reflect.get(json, "icons");
      const aliases: unknown = Reflect.get(json, "aliases");
      set = {
        icons: isRecord(icons) ? icons : {},
        aliases: isRecord(aliases) ? aliases : {},
        width: numberOr(Reflect.get(json, "width"), 16),
        height: numberOr(Reflect.get(json, "height"), 16),
      };
    }
  }
  sets.set(key, set);
  return set;
}

/** Applies an alias's flips and quarter turns around the icon's centre. */
function transformed(icon: IconData, entry: IconEntry): IconData {
  const steps: string[] = [];
  const { width: w, height: h } = icon;
  if (entry.hFlip === true) steps.push(`translate(${String(w)} 0) scale(-1 1)`);
  if (entry.vFlip === true) steps.push(`translate(0 ${String(h)}) scale(1 -1)`);
  if (typeof entry.rotate === "number" && entry.rotate % 4 !== 0) {
    steps.push(`rotate(${String((entry.rotate % 4) * 90)} ${String(w / 2)} ${String(h / 2)})`);
  }
  return steps.length === 0 ? icon : { ...icon, body: `<g transform="${steps.join(" ")}">${icon.body}</g>` };
}

function iconIn(set: IconSet, name: string, depth = 0): IconData | null {
  const own = set.icons[name];
  if (own !== undefined && typeof own.body === "string") {
    return { body: own.body, width: numberOr(own.width, set.width), height: numberOr(own.height, set.height) };
  }
  const alias = set.aliases[name];
  // Aliases point at icons or other aliases; a cycle in a broken set must not loop.
  if (alias === undefined || typeof alias.parent !== "string" || depth > 8) return null;
  const parent = iconIn(set, alias.parent, depth + 1);
  return parent === null ? null : transformed(parent, alias);
}

/** Edit distance, for the suggestion. */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row.push(
        Math.min(
          (previous[j] ?? 0) + 1,
          (row[j - 1] ?? 0) + 1,
          (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

function closest(set: IconSet, name: string): string | null {
  let best: string | null = null;
  let bestDistance = Math.max(2, Math.floor(name.length / 3)) + 1;
  for (const candidate of [...Object.keys(set.icons), ...Object.keys(set.aliases)]) {
    if (Math.abs(candidate.length - name.length) >= bestDistance) continue;
    const d = distance(name, candidate);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * Finds `prefix:name` in the sets the project at `root` has installed.
 *
 * @example
 * ```ts
 * lookupIcon("lucide:check", root); // { kind: "found", icon: { body: "<path .../>", width: 24, height: 24 } }
 * lookupIcon("lucide:chek", root); // { kind: "unknown-icon", suggestion: "check" }
 * ```
 */
export function lookupIcon(name: string, root: string): IconLookup {
  const match = NAME.exec(name);
  if (match === null) return { kind: "invalid-name" };
  const [, prefix = "", icon = ""] = match;
  const set = iconSet(prefix, root);
  if (set === null) return { kind: "unknown-set", packageName: `@iconify-json/${prefix}` };
  const found = iconIn(set, icon);
  return found === null ? { kind: "unknown-icon", suggestion: closest(set, icon) } : { kind: "found", icon: found };
}
