/**
 * The classes of shadcn/ui's input and textarea (decision 0655). Input and Textarea use them; a field with
 * `bind:value` in a live or client component uses them on the element itself, because a binding cannot pass
 * through a component call: `input(class={inputVariants()} bind:value={form.email})`.
 * Adapted from shadcn/ui (MIT licence, see ./LICENSE.md).
 */
import { variants } from "whippet-lang/ui";

const FIELD =
  "w-full min-w-0 rounded-md border border-input bg-transparent text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:aria-invalid:ring-destructive/40";

/**
 * The input's classes, with the caller's `class` merged last.
 *
 * @example
 * ```ts
 * inputVariants({ class: "max-w-sm" });
 * ```
 */
export const inputVariants = variants(
  `${FIELD} h-9 px-3 py-1 selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground`,
);

/**
 * The textarea's classes, with the caller's `class` merged last.
 *
 * @example
 * ```ts
 * textareaVariants({ class: "min-h-32" });
 * ```
 */
export const textareaVariants = variants(`${FIELD} flex field-sizing-content min-h-16 px-3 py-2`);

/**
 * The native select's classes (shadcn/ui's select trigger), by size, with the caller's `class` merged last.
 *
 * @example
 * ```ts
 * selectVariants({ size: "sm" });
 * ```
 */
export const selectVariants = variants(
  "w-full min-w-0 appearance-none rounded-md border border-input bg-transparent py-2 ps-3 pe-9 text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:ring-destructive/40 [&>option]:bg-popover [&>option]:text-popover-foreground",
  { variants: { size: { default: "h-9", sm: "h-8 py-1" } }, defaultVariants: { size: "default" } },
);
