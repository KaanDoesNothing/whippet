/**
 * The icons compiled templates carry (decision 0463). The loader appends an `addIcons({...})` call to every
 * template that uses `Icon`, with exactly the icons it names, so rendering never reads a file. Kept on
 * `globalThis`, so two copies of this module share one record.
 */
import type { IconData } from "./sets";

const ICONS = Symbol.for("whippet.icons");

function record(): Map<string, IconData> {
  const known: unknown = Reflect.get(globalThis, ICONS);
  // Only this function stores a value under the symbol.
  if (known instanceof Map) return known as Map<string, IconData>;
  const created = new Map<string, IconData>();
  Reflect.set(globalThis, ICONS, created);
  return created;
}

/**
 * Records icons by full name; compiled templates call it when they load.
 *
 * @example
 * ```ts
 * addIcons({ "lucide:check": { body: '<path d="M20 6L9 17l-5-5"/>', width: 24, height: 24 } });
 * ```
 */
export function addIcons(icons: Readonly<Record<string, IconData>>): void {
  const known = record();
  for (const [name, icon] of Object.entries(icons)) known.set(name, icon);
}

/**
 * A recorded icon, or `undefined`.
 *
 * @example
 * ```ts
 * iconData("lucide:check")?.width; // 24
 * ```
 */
export function iconData(name: string): IconData | undefined {
  return record().get(name);
}
