# 0674: AspectRatio, Collapsible, ScrollArea, Toggle, ToggleGroup and Field

**Status:** accepted, 2026-12-31. Part of [0650](0650-shadcn-port-structure.md); ports items listed in
[0669](0669-shadcn-port-gaps.md).

- **AspectRatio** uses CSS `aspect-ratio` through a fixed set of classes (`ratio="16/9"`), so no `style` attribute is
  written and a strict `style-src` holds. shadcn/ui takes any number; eight common ratios cover its examples.
- **Collapsible** is the browser's `<details>` with CollapsibleTrigger as its `<summary>`: no script for the toggle,
  the page's search finds the hidden content. `open` is bindable (0671) through the `toggle` event.
- **ScrollArea** is the browser's own scrolling with thin scrollbars in the theme's colors (`scrollbar-color`), not
  shadcn/ui's custom scrollbar: touch, wheel and keyboard keep working. It is a named, focusable region (axe's
  `scrollable-region-focusable`).
- **Toggle** is a button with `aria-pressed`, classes in `toggle-variants.ts`; `pressed` is bindable.
- **ToggleGroup** takes its items as data (`items`) and is a WAI-ARIA toolbar with roving focus. shadcn/ui composes
  ToggleGroupItem children; here the group's browser code needs the items together, which content passed in cannot
  give it. `value` is always a list (one item at most with `type="single"`) and is bindable.
- **Field** (FieldSet, FieldLegend, FieldGroup, Field, FieldLabel, FieldContent, FieldDescription, FieldError,
  FieldSeparator) is static markup with shadcn/ui's class lists; FieldError takes `errors` as `defineForm` and live
  actions give them, and writes nothing without one.
