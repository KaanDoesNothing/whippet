/**
 * `variants()` (decision 0654): the class list of a component from its props, in the shape of
 * `class-variance-authority`'s `cva`, which shadcn/ui builds every component with. The result goes through `cn()`,
 * so the caller's `class` wins over the defaults.
 */
import { cn, type ClassValue } from "./cn";

/** For each variant name, the classes of each of its values. */
type VariantMap = Readonly<Record<string, Readonly<Record<string, ClassValue>>>>;

/** A value of a variant: one of its keys, with `"true"`/`"false"` keys also accepting booleans. */
type ValueOf<Values> = keyof Values | (keyof Values extends "true" | "false" ? boolean : never);

/**
 * The props a `variants()` function takes: one optional value per variant, and `class` for the caller's classes.
 *
 * @example
 * ```ts
 * type ButtonProps = VariantProps<typeof buttonVariants>; // { variant?: "default" | "outline"; size?: ... }
 * ```
 */
export type VariantSelection<V extends VariantMap> = {
  readonly [K in keyof V]?: ValueOf<V[K]> | null | undefined;
} & { readonly class?: ClassValue; readonly className?: ClassValue };

/**
 * What `variants()` takes after the base classes, as in `cva`.
 *
 * @example
 * ```ts
 * const config: VariantConfig<{ size: { sm: string; lg: string } }> = { variants: { size: { sm: "h-8", lg: "h-10" } } };
 * ```
 */
export interface VariantConfig<V extends VariantMap> {
  readonly variants?: V;
  readonly defaultVariants?: { readonly [K in keyof V]?: ValueOf<V[K]> };
  /** Extra classes when several variants have given values at once. */
  readonly compoundVariants?: readonly ({
    readonly [K in keyof V]?: ValueOf<V[K]> | readonly ValueOf<V[K]>[];
  } & { readonly class?: ClassValue; readonly className?: ClassValue })[];
}

/**
 * The props of a function made by `variants()`, without `class`, as `cva`'s `VariantProps`.
 *
 * @example
 * ```ts
 * type Size = VariantProps<typeof buttonVariants>["size"];
 * ```
 */
export type VariantProps<F> = F extends (selection?: infer S) => string
  ? Omit<NonNullable<S>, "class" | "className">
  : never;

/** A variant value as the key of its classes: `true` is `"true"`, as in `cva`. */
function key(value: unknown): string | null {
  if (typeof value === "string") return value;
  return typeof value === "number" || typeof value === "boolean" ? String(value) : null;
}

/**
 * Makes a function that returns the classes for a selection of variants: the base, each chosen (or default)
 * value's classes, the matching compound variants, then `class`, merged by `cn()`.
 *
 * @example
 * ```ts
 * export const buttonVariants = variants("inline-flex items-center rounded-md", {
 *   variants: {
 *     variant: { default: "bg-primary text-primary-foreground", outline: "border bg-background" },
 *     size: { default: "h-9 px-4", sm: "h-8 px-3" },
 *   },
 *   defaultVariants: { variant: "default", size: "default" },
 * });
 * buttonVariants({ variant: "outline", class: "w-full" }); // "inline-flex ... border bg-background h-9 px-4 w-full"
 * ```
 */
export function variants<V extends VariantMap = VariantMap>(
  base: ClassValue,
  config: VariantConfig<V> = {},
): (selection?: VariantSelection<V>) => string {
  const map: VariantMap = config.variants ?? {};
  const defaults: Readonly<Record<string, unknown>> = config.defaultVariants ?? {};
  // Every name the answer can depend on: the variants and the names compound variants test.
  const names = new Set(Object.keys(map));
  for (const compound of config.compoundVariants ?? []) {
    for (const name of Object.keys(compound)) if (name !== "class" && name !== "className") names.add(name);
  }
  // The answer depends only on the value chosen for each name and on the caller's classes, so it is remembered by
  // them when the caller's classes are text: a button renders with the same few selections on every page, and
  // merging 300 characters of classes each time was measurable (decision 0890). Bounded, as values may come from
  // data.
  const results = new Map<string, string>();
  return (selection = {}) => {
    const chosen = (name: string): string | null => {
      const given = key(Reflect.get(selection, name));
      return given ?? key(defaults[name]);
    };
    const extra = [selection.class, selection.className];
    const text = extra.every((value) => value === undefined || value === null || typeof value === "string");
    const cacheKey = text ? JSON.stringify([...[...names].map(chosen), ...extra]) : null;
    if (cacheKey !== null) {
      const known = results.get(cacheKey);
      if (known !== undefined) return known;
    }
    const merged = resolve(chosen, selection);
    if (cacheKey !== null) {
      if (results.size >= RESULT_LIMIT) {
        const oldest = results.keys().next();
        if (oldest.done !== true) results.delete(oldest.value);
      }
      results.set(cacheKey, merged);
    }
    return merged;
  };

  function resolve(chosen: (name: string) => string | null, selection: VariantSelection<V>): string {
    const parts: ClassValue[] = [base];
    for (const [name, values] of Object.entries(map)) {
      const value = chosen(name);
      if (value !== null && Object.hasOwn(values, value)) parts.push(values[value]);
    }
    for (const compound of config.compoundVariants ?? []) {
      const matches = Object.entries(compound).every(([name, wanted]) => {
        if (name === "class" || name === "className") return true;
        const value = chosen(name);
        return Array.isArray(wanted) ? wanted.map(key).includes(value) : key(wanted) === value;
      });
      if (matches) parts.push(compound.class, compound.className);
    }
    parts.push(selection.class, selection.className);
    return cn(parts);
  }
}

/** How many answers each `variants()` function remembers. */
const RESULT_LIMIT = 256;
