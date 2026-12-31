---
title: Theming
description: "The shadcn/ui theme in Whippet: CSS variables as a Tailwind v4 theme, light and dark with the color mode, base color presets, and the UI kit in the same colors."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Button.whip
---

The port is themed by shadcn/ui's CSS variables: `--background`, `--foreground`, `--primary`, `--muted`, `--border`, `--radius` and the rest. `whippet ui init` writes them into your Tailwind input; change them, or paste a theme from [shadcn/ui's theme gallery](https://ui.shadcn.com/themes), and every component follows, in light and dark.

::Sample(name="shadcn/Button")

::ShadcnDemo(label="Themed buttons")
  ::Example

## How it works

`whippet ui init` writes this into `app/tailwind.css` (or the input your config names):

```css
@import "tailwindcss";
@import "whippet-lang/ui/shadcn/theme.css";
@import "whippet-lang/ui/shadcn/kit.css";

/* The color mode (colorMode in whippet.config.ts) puts `dark` on <html>. */
@custom-variant dark (&:where(.dark, .dark *));

/* The shadcn/ui theme, base color neutral. */
:root {
  --radius: 0.625rem;
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  /* ... */
}

.dark {
  --background: oklch(0.145 0 0);
  /* ... */
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
```

- **`theme.css`** maps the variables to Tailwind colors and radii with `@theme inline`, as shadcn/ui's Tailwind v4 setup does, so `bg-primary`, `text-muted-foreground` and `rounded-md` follow the theme. It also tells Tailwind to scan the port's components in the package.
- **`kit.css`** sets the UI kit's `--ui-*` tokens from the theme and gives the kit's parts shadcn/ui's sizes, so Tabs, DropdownMenu, Combobox and DataTable match the rest. The kit keeps its own look in apps that do not import it.
- **Light and dark** follow the [color mode](/guides/color-mode): its head script puts `dark` on `<html>` before the first paint, and the `.dark` block applies. `colorMode` must be on; `init` turns it on.
- **Your variables win:** they are plain CSS in your file. A theme copied from shadcn/ui's gallery uses the same names, and `--chart-1` to `--chart-5` and the `--sidebar-*` colors are there for your own components.

## Options

`whippet ui init --base-color <name>` chooses the preset, as shadcn/ui's CLI does:

| Base color | Look |
| ---------- | ---- |
| `neutral` (default) | Pure grays |
| `zinc` | Cool grays |
| `slate` | Blue grays |
| `stone` | Warm grays |
| `gray` | Gray with a little blue |

## Limits

- Tailwind CSS v4 only, through `tailwind` in `whippet.config.ts` ([styles](/guides/styles)).
- The UI kit's own rules have no specificity (decision 0523) but are not in a cascade layer, so a Tailwind utility on a kit component's inner part does not beat them; `kit.css` uses plain class rules for the same reason ([decision 0669](/contributing/decisions)).
