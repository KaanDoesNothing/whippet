# 0653: The shadcn/ui theme, its presets, and the UI kit in its colors

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md).

## Decision

- **`theme.css`** is shadcn/ui's Tailwind v4 `@theme inline` block: `--color-background: var(--background)` and
  so on for every theme variable (chart and sidebar colors included), and `--radius-sm` to `--radius-xl` from
  `--radius`. With `--radius: 0.5rem` the radii equal Tailwind's defaults, which the docs site uses outside its demos.
- **The variables belong to the app.** `whippet ui init` writes `:root` and `.dark` blocks of one preset into the
  app's Tailwind input, with shadcn/ui's `@layer base` rules and `@custom-variant dark (&:where(.dark, .dark *))`,
  so a theme copied from shadcn/ui's gallery replaces them as is.
- **Presets** are shadcn/ui's base colors with Tailwind v4 (OKLCH) values: neutral (default), zinc, slate, stone,
  gray, in `themes.ts`, copied from shadcn/ui's registry (`/r/colors/<name>.json`, `cssVarsV4`).
- **Light and dark follow the color mode (0464):** its head script sets `dark` on `<html>` before the first paint;
  `init` turns `colorMode` on. Without a script the page is light.
- **`kit.css`** maps the UI kit's `--ui-*` tokens (0523) to the theme on `:root` and gives the kit's parts
  shadcn/ui's sizes (outline buttons, inputs, popover surfaces, the segmented tab list, accordion borders, table
  cells). Rules use one class: the kit's rules are wrapped in `:where()` and so lose to them. A separate file, so
  the kit keeps its own look where the bridge is not imported (the docs site's UI kit pages).

## Found on the way

The kit's stylesheets are not in a cascade layer. Tailwind v4 puts utilities in `@layer utilities`, and unlayered
rules beat every layer whatever their specificity, so a Tailwind utility does not override a kit rule, which 0523
promised. `kit.css` is unlayered for the same reason. Raised in 0669 with a proposed fix.
