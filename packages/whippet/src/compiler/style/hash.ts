/**
 * The scope attribute of a component: `data-w-` and a short hash of the component id (decision 0150).
 */

/**
 * FNV-1a over the UTF-16 code units of `text`, as an unsigned 32-bit number. Small, fast and stable across
 * platforms; it only has to keep the attributes of one project apart, not resist attacks.
 *
 * @example
 * ```ts
 * fnv1a("") === 0x811c9dc5; // true
 * ```
 */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * The attribute that marks every element a component renders, derived from its id so it is the same on every
 * machine and in every build.
 *
 * @example
 * ```ts
 * scopeAttribute("app/components/Card"); // "data-w-" followed by seven base-36 characters
 * ```
 */
export function scopeAttribute(id: string): string {
  return `data-w-${fnv1a(id).toString(36).padStart(7, "0")}`;
}
