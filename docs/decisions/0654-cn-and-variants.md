# 0654: `cn()` and `variants()` in `whippet-lang/ui`

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md). No new dependency.

## Decision

- **`cn(...values)`** joins class values like `clsx` (strings, numbers, nested arrays, objects of booleans) and
  resolves Tailwind conflicts like `tailwind-merge`: a class is dropped when a later class of the same group, with the
  same variants and the same `!important`, follows it. Groups cover what the port and most apps use: display,
  position, spacing (with `p` replacing `px`/`pt`, not the reverse), sizes (`size` replacing `w`/`h`), inset, flex
  and grid, alignment, typography (font size vs. color vs. alignment for `text-*`, with arbitrary `text-[14px]`
  told from `text-[#333]`), backgrounds, radius per corner, border width per side vs. color vs. style, ring, outline,
  shadow, opacity, transitions, cursor and more. Variants are compared as a set, so `dark:hover:` equals `hover:dark:`.
  **An unknown class is always kept**: the worst case is one class too many.
- **`variants(base, { variants, defaultVariants, compoundVariants })`** has the shape of `cva`, so shadcn/ui's
  definitions port line by line; `true`/`false` keys take booleans; `class` and `className` merge last through
  `cn()`. `VariantProps<typeof f>` types the props.
- **Exported from `whippet-lang/ui`** (the area of the kit). They run on the server, where templates compute classes
  from props. They are not browser-safe imports (0511): `whippet-lang/ui` also exports the `ui` module, which
  imports `node:path`. A class that changes in the browser uses `.name={state}`.

## Not chosen

- **`tailwind-merge` and `class-variance-authority` as dependencies:** tailwind-merge knows every Tailwind utility
  and its config, about 20 kB minified, updated with each Tailwind release; the port needs the common groups.
  A record per dependency would be needed, and Whippet keeps `whippet-lang`'s dependencies to `oxc-parser`.

## Limits

Arbitrary properties (`[mask-type:luminance]`), plugin utilities and conflicts between a shorthand and an arbitrary
value of another group are kept as they are. The tests list every group.
