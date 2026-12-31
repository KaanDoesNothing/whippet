# 0018: A shadcn/ui port for Whippet

**Status:** accepted, 2026-12-31. The user asked for "a port of shadcn for whippet".

shadcn/ui is a set of React components that a CLI copies into a project as source, styled with Tailwind and themed
with CSS variables. React cannot run in Whippet's browser runtime, and shipping it would undo the tiny runtime, so
this is a port of the ideas, names and look, not of the code that runs.

## Decision

1. **Theme:** shadcn's CSS variables (`--background`, `--foreground`, `--card`, `--popover`, `--primary`,
   `--secondary`, `--muted`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`, `--radius`, chart and
   sidebar colors) as a Tailwind v4 theme, mapped onto the UI kit's `--ui-*` tokens (decision 0523), so a theme
   copied from shadcn's theme gallery restyles every Whippet component, with light and dark following color mode.
2. **Components:** Whippet versions of the shadcn components with the same names, props and variants (`variant`,
   `size`, `asChild`-style composition through slots), built on the accessible UI kit where it has the behaviour
   (dialog, sheet, dropdown menu, popover, tooltip, tabs, accordion, command, select/combobox, table), and as plain
   styled components where shadcn's are (button, badge, card, input, label, textarea, separator, skeleton, alert,
   avatar, breadcrumb, pagination, switch, checkbox, radio group, progress, slider, toast/sonner, form).
   A `cn()` helper merges classes so an app's Tailwind classes override defaults.
3. **"You own the code":** `whippet ui init` (theme, Tailwind, `components.json`-style config) and
   `whippet ui add <names>` copy the component sources into `app/components/ui/` for editing, reading a registry
   in shadcn's JSON registry format so a Whippet registry can be hosted the same way.
4. **Licence:** shadcn/ui is MIT licensed; the port credits it and includes its licence notice where its class
   lists or structure are adapted.

Pages using only static components ship no JavaScript; interactive ones load only their own browser code, as the
UI kit does.
