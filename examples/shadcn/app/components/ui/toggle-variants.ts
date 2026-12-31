/**
 * The classes of shadcn/ui's toggle, by variant and size (decision 0674). Toggle and ToggleGroup use them.
 * Adapted from shadcn/ui (MIT licence, see ./LICENSE.md).
 */
import { variants } from "whippet-lang/ui";

/**
 * The toggle's classes for a variant and a size, with the caller's `class` merged last.
 *
 * @example
 * ```ts
 * toggleVariants({ variant: "outline", size: "sm" });
 * ```
 */
export const toggleVariants = variants(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-[color,box-shadow] outline-none hover:bg-muted hover:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-checked:bg-accent aria-checked:text-accent-foreground motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline: "border border-input bg-transparent shadow-xs hover:bg-accent hover:text-accent-foreground",
      },
      size: {
        default: "h-9 min-w-9 px-2",
        sm: "h-8 min-w-8 px-1.5",
        lg: "h-10 min-w-10 px-2.5",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/**
 * A toggle variant, for props that pass one on.
 *
 * @example
 * ```ts
 * const variant: ToggleVariant = "outline";
 * ```
 */
export type ToggleVariant = "default" | "outline";

/**
 * A toggle size, for props that pass one on.
 *
 * @example
 * ```ts
 * const size: ToggleSize = "sm";
 * ```
 */
export type ToggleSize = "default" | "sm" | "lg";
